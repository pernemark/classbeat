"""The ``song_timed`` events (ADR 0043 section 7, #1665; ``songs.song_marks``), as jobs on the fakes
(``songtools``' and ``composertools``' worlds with the fake spotdown). Never the network.

- a timed song of the chosen list is marked as it ends, not after the batch; a missing or untimed
  one never; a replaced song keeps its place's one mark; at most one for each position and claim;
- a kept song whose timing is carried is marked when the analysis starts (a swap, "Change songs");
- a write that fails never ends a good run; a lost lease does; no transaction is open while
  spotdown is called or waited for.
"""

import uuid
from collections.abc import Mapping
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text

from classbeat.db import DatabaseRoleError
from classbeat.jobs import JobFailure
from classbeat.jobs.errors import LeaseLost, RunStopped
from classbeat.jobs.fence import FencedSession
from classbeat.jobs.run import JobRun
from classbeat.songs import pick_analyse, pick_match_batch, song_marks
from classbeat.songs.song_marks import SongMarks
from classbeat.spotdown.client import SpotdownClient
from composertools import ComposerEnv, change_script, swap, swap_script
from pickfake import call, entries, turn
from songanalysisdocs import youtube_doc
from songtools import Rider, SongEnv, choose_turns, pool_turns, song_id
from spotdownfake import FakeSpotdown, spotdown
from spotifycore import mowl_bpm
from spotifyfake import USER_A

__all__ = ["spotdown"]  # the fixture

pytestmark = pytest.mark.usefixtures("songenv")

ALL = list(range(1, 9))  # the eight places of ``choose_turns``' list, from 1
CLIMB, SPRINT, RECOVERY = 4, 6, 10  # the songs at places 3, 5 and 4 (no spare for the recovery)


def script(*more: dict[str, Any]) -> dict[str, Any]:
    return {"model": "fake-model", "turns": [*pool_turns(), *choose_turns(), *more]}


def lose(fake: FakeSpotdown, *songs: int) -> None:
    """Every source of these songs is gone: missing."""
    for n in songs:
        for source in (f"vid{n:08d}", f"alt{n:08d}"):
            fake.ends_by_source[f"youtube:{source}"] = ["source_unavailable"]


def untime_the_recovery(songenv: SongEnv, fake: FakeSpotdown) -> None:
    """Place 4 ends untimed: its song is lost, it has no spare and a search finds nothing."""
    lose(fake, RECOVERY)
    for n in range(14, 20):
        songenv.fake.catalogue[song_id(n)]["name"] += " [not_found]"
    songenv.script = script(
        turn(call("search_tracks", {"query": "beta"}, expect={"ok": True})),
        turn(
            call(
                "submit_pool",
                entries(*[(r, "recovery") for r in range(4, 10)]),
                expect={"accepted": True},
            )
        ),
    )


def marks(songenv: SongEnv, job_id: UUID) -> list[tuple[int, int, int]]:
    """(lease_version, position, of) of the job's marks in order; the payload holds only those."""
    rows = songenv.sql(
        "SELECT lease_version, payload FROM job_events WHERE job_id = :j AND kind = 'song_timed' "
        "ORDER BY seq",
        j=job_id,
    ).all()
    assert all(set(r.payload) == {"position", "of"} for r in rows)
    return [(r.lease_version, r.payload["position"], r.payload["of"]) for r in rows]


def places(songenv: SongEnv, job_id: UUID) -> list[int]:
    """The places marked by a job of one claim, each at most once and out of eight."""
    found = marks(songenv, job_id)
    assert {v for v, _, _ in found} <= {songenv.row(job_id).lease_version}
    assert {of for _, _, of in found} <= {8}
    got = [p for _, p, _ in found]
    assert len(got) == len(set(got))
    return got


@pytest.fixture
def seen_at_calls(songenv: SongEnv, monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """The marks stored when each request for an analysis is made. Every call to spotdown and every
    wait also checks that the worker holds no transaction open."""
    seen: list[int] = []

    def no_transaction() -> None:
        held = songenv.sql(
            "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() "
            "AND usename = 'classbeat_app' AND state LIKE 'idle in transaction%'"
        ).scalar_one()
        assert held == 0, "a transaction is open across a network wait"

    def watch(owner: Any, name: str, *, count: bool = False) -> None:
        real = getattr(owner, name)

        async def watched(*args: Any, **kwargs: Any) -> Any:
            no_transaction()
            if count:
                stored = "SELECT count(*) FROM job_events WHERE kind = 'song_timed'"
                seen.append(songenv.sql(stored).scalar_one())
            return await real(*args, **kwargs)

        monkeypatch.setattr(owner, name, watched)

    watch(SpotdownClient, "start_analysis", count=True)
    watch(SpotdownClient, "poll")
    watch(SpotdownClient, "get_analysis")
    watch(pick_match_batch, "_sleep")
    return seen


async def picked(songenv: SongEnv, rider: Rider | None = None, **extra: Any) -> tuple[UUID, UUID]:
    job_id, revision_id, _ = await songenv.waiting(rider or await songenv.rider(), **extra)
    return job_id, revision_id


def timing(songenv: SongEnv, revision_id: UUID) -> list[str | None]:
    return [s.get("timing") for s in songenv.revision(revision_id).content["songs"]]


# --- as each song ends ------------------------------------------------------------------------


async def test_each_timed_song_is_marked_before_the_next_one_is_asked_for(
    songenv: SongEnv, spotdown: FakeSpotdown, seen_at_calls: list[int]
) -> None:
    for n in range(20):  # analysed already: each ends on its first request
        spotdown.add_analysis(None, f"youtube:vid{n:08d}")
    songenv.script = script()
    job_id, _ = await picked(songenv)
    assert places(songenv, job_id) == ALL
    assert seen_at_calls == list(range(8))  # not all after the batch


async def test_a_replaced_song_is_marked_when_its_spare_is_timed(
    songenv: SongEnv, spotdown: FakeSpotdown
) -> None:
    lose(spotdown, CLIMB)
    songenv.script = script()
    job_id, revision_id = await picked(songenv)
    assert songenv.revision(revision_id).content["songs"][2]["spotify_id"] == song_id(5)
    assert places(songenv, job_id) == [1, 2, 4, 5, 6, 7, 8, 3]


async def test_a_song_that_stays_untimed_is_never_marked(
    songenv: SongEnv, spotdown: FakeSpotdown
) -> None:
    untime_the_recovery(songenv, spotdown)
    job_id, revision_id = await picked(songenv)
    assert timing(songenv, revision_id)[3] == "untimed"
    assert places(songenv, job_id) == [1, 2, 3, 5, 6, 7, 8]


@pytest.mark.parametrize("spare_lost", [False, True])
async def test_a_refined_song_has_one_mark(
    songenv: SongEnv, spotdown: FakeSpotdown, spare_lost: bool
) -> None:
    """Timed but unsuitable: marked once, whether its spare is timed or the original goes back."""
    tempo = float(mowl_bpm(song_id(CLIMB))) * 1.2
    source = f"vid{CLIMB:08d}"
    spotdown.documents[f"youtube:{source}"] = youtube_doc(source, tempo)
    if spare_lost:
        lose(spotdown, 5)
    songenv.script = script()
    job_id, revision_id = await picked(songenv)
    third = songenv.revision(revision_id).content["songs"][2]["spotify_id"]
    assert third == song_id(CLIMB if spare_lost else 5)
    assert places(songenv, job_id) == ALL


# --- each claim starts again --------------------------------------------------------------------


async def test_a_retry_and_a_hand_back_each_start_the_count_again(
    songenv: SongEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = SongMarks.timed
    claims: list[UUID] = []

    async def interrupted(self: SongMarks, position: int) -> None:
        await real(self, position)
        if len(claims) == 1 and len(self.tried) == 3:
            self.run.shutdown.set()  # handed back: the attempt is not counted
        if len(claims) == 2 and len(self.tried) == 4:
            raise JobFailure("upstream_unavailable")  # retried: it is

    monkeypatch.setattr(SongMarks, "timed", interrupted)
    songenv.script = script()
    job_id = await songenv.created(await songenv.rider())
    states = []
    for _ in range(3):
        claims.append(job_id)
        row = await songenv.run(job_id)
        states.append((row.state, row.attempt))
    assert states == [("queued", 0), ("queued", 1), ("waiting_for_approval", 2)]
    found = marks(songenv, job_id)
    by_claim: dict[int, list[int]] = {}
    for version, position, of in found:
        assert of == 8
        by_claim.setdefault(version, []).append(position)
    first, second, third = (by_claim[v] for v in sorted(by_claim))
    assert (len(first), len(second), sorted(third)) == (3, 4, ALL)
    assert all(len(p) == len(set(p)) for p in by_claim.values())
    kinds = [k for k in songenv.kinds(job_id) if k in ("claimed", "song_timed")]
    assert kinds == ["claimed"] + ["song_timed"] * 3 + ["claimed"] + ["song_timed"] * 4 + [
        "claimed"
    ] + ["song_timed"] * 8  # fmt: skip


# --- the kept songs of a replace ------------------------------------------------------------------


def replace_script() -> dict[str, Any]:
    """Slot 2 is replaced by song 13; every other song is kept."""
    listed = [("kept", 0, "warmup"), ("kept", 1, "build"), ("pool", 0, "climb")]
    rest = [(2, "recovery"), (3, "sprint"), (4, "sprint"), (5, "recovery"), (6, "cooldown")]
    pool = entries(*[(r, "climb") for r in range(3, 9)])
    return {
        "model": "fake-model",
        "turns": [
            turn(call("search_tracks", {"query": "beta"}, expect={"ok": True})),
            turn(call("submit_pool", pool, expect={"accepted": True})),
            *choose_turns(listed + [("kept", i, role) for i, role in rest]),
        ],
    }


async def replaced(songenv: SongEnv) -> tuple[UUID, UUID]:
    rider = await songenv.rider()
    job_id, revision = await picked(songenv, rider)
    class_id = str(songenv.row(job_id).class_id)
    await rider.browser.post(f"/api/jobs/{job_id}/cancel")
    songenv.sql("DELETE FROM job_events WHERE job_id = :j AND kind = 'song_timed'", j=job_id)
    songenv.script = replace_script()
    seed = {"song_list_revision_id": str(revision), "replace": [2]}
    return await picked(songenv, rider, class_id=class_id, seed=seed)


async def test_kept_songs_are_marked_before_the_new_song_is_asked_for(
    songenv: SongEnv, seen_at_calls: list[int]
) -> None:
    songenv.script = script()
    seen_at_calls.clear()
    job_id, _ = await replaced(songenv)
    assert places(songenv, job_id) == [1, 2, 4, 5, 6, 7, 8, 3]
    assert seen_at_calls[8:] == [7]  # the one analysis of the replace


async def test_a_kept_song_that_is_untimed_is_not_marked(
    songenv: SongEnv, spotdown: FakeSpotdown
) -> None:
    untime_the_recovery(songenv, spotdown)
    rider = await songenv.rider()
    job_id, revision = await picked(songenv, rider)
    class_id = str(songenv.row(job_id).class_id)
    await rider.browser.post(f"/api/jobs/{job_id}/cancel")
    for track in songenv.fake.catalogue.values():  # the replace's candidates are matched
        track["name"] = track["name"].replace(" [not_found]", "")
    songenv.script = replace_script()
    seed = {"song_list_revision_id": str(revision), "replace": [2]}
    new_job, new_list = await picked(songenv, rider, class_id=class_id, seed=seed)
    assert timing(songenv, new_list)[3] == "untimed"
    assert places(songenv, new_job) == [1, 2, 5, 6, 7, 8, 3]


async def test_a_composers_fill_swap_and_change(cenv: ComposerEnv) -> None:
    songenv = cenv.songenv
    rider = await songenv.rider()
    class_id, _ = await cenv.sketched(rider)
    fill_id, list_id, _ = await cenv.waiting(rider, class_id)
    assert sorted(places(songenv, fill_id)) == ALL
    made = await swap(rider, class_id, list_id)
    swap_id = UUID(made.json()["job_id"])
    songenv.script = swap_script()
    row = await songenv.run(swap_id)
    assert row.state == "waiting_for_approval", (row.state, row.error_category)
    assert places(songenv, swap_id) == [1, 2, 4, 5, 6, 7, 8, 3]  # the kept ones first
    message = str(uuid.uuid4())
    base = f"/api/classes/{class_id}/pending-messages"
    await rider.browser.post(base, {"message_id": message, "body": "A longer warm-up."})
    sent = await rider.browser.post(f"{base}/{message}/submit", None)
    songenv.script = change_script()
    row = await songenv.run(UUID(sent.json()["job_id"]))
    assert row.state == "waiting_for_approval", (row.state, row.error_category)
    assert places(songenv, row.id) == []  # every song is kept: no list is chosen or analysed


async def test_a_list_from_the_users_own_playlist(songenv: SongEnv, spotdown: FakeSpotdown) -> None:
    own = [0, 2, CLIMB, RECOVERY, SPRINT, 7, 11, 12]
    lose(spotdown, CLIMB)  # the user's own song has no spare: it stays, untimed
    uris = [f"spotify:track:{song_id(n)}" for n in own]
    mine = songenv.fake.add_playlist(USER_A, "My Tuesday ride", uris)
    source = {"source": "mowl_spotify_playlist", "spotify_playlist_id": mine.id}
    job_id, _ = await picked(songenv, source=source)
    assert places(songenv, job_id) == [1, 2, 4, 5, 6, 7, 8]


# --- a failing write ----------------------------------------------------------------------------


def failing_event(
    monkeypatch: pytest.MonkeyPatch, error: Exception | None, *, first: int = 0
) -> list[int]:
    """The marks' writes fail after ``first`` good ones: with ``error``, or (``None``) refused by
    the database inside the transaction."""
    tried: list[int] = []
    real = FencedSession.event

    async def event(
        self: FencedSession, kind: str, payload: Mapping[str, Any] | None = None
    ) -> int:
        if kind != song_marks.KIND:
            return await real(self, kind, payload)
        tried.append(1)
        if len(tried) <= first:
            return await real(self, kind, payload)
        if error is None:
            await self.db.execute(text("SELECT 1 / 0"))
        raise error or AssertionError("the database accepted it")

    monkeypatch.setattr(FencedSession, "event", event)
    return tried


@pytest.mark.parametrize(
    "error", [None, OSError("x"), ValueError("x"), KeyError("x"), TimeoutError("x")], ids=repr
)
async def test_a_mark_that_cannot_be_written_does_not_end_the_run(
    songenv: SongEnv,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    error: Exception | None,
) -> None:
    tried = failing_event(monkeypatch, error, first=2)
    songenv.script = script()
    job_id, revision_id = await picked(songenv)
    assert timing(songenv, revision_id) == ["approximate"] * 8
    assert len(tried) == 8  # each place once: none is tried again
    assert places(songenv, job_id) == [1, 2]
    logged = [r for r in caplog.records if r.getMessage() == "song mark not written"]
    assert len(logged) == 6
    assert "Ride Song" not in str([r.__dict__ for r in logged])


async def test_kept_songs_that_cannot_be_read_for_their_marks_do_not_end_the_run(
    songenv: SongEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_: Any) -> list[int]:
        raise KeyError("position")

    monkeypatch.setattr(song_marks, "kept_timed", broken)
    songenv.script = script()
    job_id, _ = await replaced(songenv)
    assert places(songenv, job_id) == [3]


async def test_a_lease_lost_before_a_mark_stops_the_run(
    songenv: SongEnv, spotdown: FakeSpotdown, monkeypatch: pytest.MonkeyPatch
) -> None:
    real, asked = pick_analyse.outcome_of, []

    def losing(*args: Any) -> Any:
        if not asked:
            songenv.sql("UPDATE jobs SET lease_version = lease_version + 1")
            asked.append(len(spotdown.seen))
        return real(*args)

    monkeypatch.setattr(pick_analyse, "outcome_of", losing)
    songenv.script = script()
    job_id = await songenv.created(await songenv.rider())
    row = await songenv.run(job_id)
    assert (row.state, row.approval_revision_id) == ("running", None)  # the reaper's to requeue
    assert marks(songenv, job_id) == []
    assert asked == [len(spotdown.seen)]  # spotdown is not called again


# --- ``SongMarks`` alone --------------------------------------------------------------------------


class Fenced:
    """A run whose fenced transaction raises ``error``, or records the events."""

    def __init__(self, error: Exception | None = None) -> None:
        self.error, self.lease, self.job_id = error, self, "job-1"
        self.events: list[tuple[str, dict[str, Any]]] = []

    def fenced(self) -> "Fenced":
        return self

    async def __aenter__(self) -> "Fenced":
        if self.error is not None:
            raise self.error
        return self

    async def __aexit__(self, *_: object) -> None:
        return None

    async def event(self, kind: str, payload: Mapping[str, Any]) -> None:
        self.events.append((kind, dict(payload)))


def of_run(run: Fenced) -> SongMarks:
    fake: Any = run
    typed: JobRun = fake
    return SongMarks(typed, 8)


async def test_a_position_is_written_once() -> None:
    run = Fenced()
    made = of_run(run)
    for position in (0, 7, 0):
        await made.timed(position)
    assert run.events == [
        ("song_timed", {"position": 1, "of": 8}),
        ("song_timed", {"position": 8, "of": 8}),
    ]


async def test_a_lost_lease_and_a_wrong_role_are_not_swallowed() -> None:
    with pytest.raises(RunStopped) as stopped:
        await of_run(Fenced(LeaseLost())).timed(0)
    assert stopped.value.reason == "lost"
    with pytest.raises(DatabaseRoleError):
        await of_run(Fenced(DatabaseRoleError("role"))).timed(0)


async def test_a_transaction_that_cannot_be_opened_costs_only_that_mark() -> None:
    run = Fenced(OSError("connection refused"))
    made = of_run(run)
    await made.timed(0)
    run.error = None
    await made.timed(0)  # not tried again
    await made.timed(1)
    assert run.events == [("song_timed", {"position": 2, "of": 8})]
