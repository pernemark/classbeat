"""ADR 0040, the #1577 amendment, item 4: the analysis stage when a missing song has no spare, on
its own (``pick_analyse.analyse_list``), with the spotdown calls, the document reading and the
budget row faked: a replacement search first, then the song accepted untimed with a warning,
bounded; the rounds shared; and the log line on every ending. No network, no database.
"""

import logging
from collections.abc import Sequence
from types import SimpleNamespace
from typing import Any

import pytest

from classbeat.agent import ChosenList
from classbeat.agent.choose_songs import ChosenSong
from classbeat.agent.pick_pool import PoolPick
from classbeat.agent.songs import PoolTrack
from classbeat.jobs import JobFailure
from classbeat.songs import pick_analyse
from classbeat.songs.pick_analyse_batch import Ended, Got, Want
from classbeat.songs.pick_match import MatchedPool
from classbeat.songs.pick_outcome import Missing
from classbeat.songs.pick_search_port import Searched
from classbeat.songs.song_marks import SongMarks
from classbeat.spotdown import song_match_policy
from classbeat.spotdown.match_model import Candidate as Source
from classbeat.spotdown.song_analysis_record_model import KEY, SongOutcome, untimed_positions
from classbeat.spotdown.song_match_policy import TrackMatch
from classbeat.spotdown.song_swap_calc import Candidate
from classbeat.spotdown.track_fit_policy import Fit

ROLES = ["warmup", "build", "climb", "recovery", "sprint", "sprint", "recovery", "cooldown"]
SOURCE = Source("youtube:v", 0.9, "confident", 240.0, 0.0, "ok", None, None)


def sid(name: str) -> str:
    return f"{name:0>22}"[:22]


def pool(listed: Sequence[str], spares: Sequence[tuple[str, str, str]] = ()) -> MatchedPool:
    """The list's songs and ``spares`` (id, role, use) as a matched pool."""
    picks = [PoolPick(n, r, i) for n, (i, r) in enumerate(zip(listed, ROLES, strict=True))]
    uses = dict.fromkeys(listed, "timing")
    for n, (i, role, use) in enumerate(spares):
        picks.append(PoolPick(100 + n, role, i))
        uses[i] = use
    candidates = {
        p.spotify_id: Candidate(p.spotify_id, p.role, f"T {p.spotify_id}", "A",
                                uses[p.spotify_id], "matched", 0.9)  # pyright: ignore[reportArgumentType]
        for p in picks
    }  # fmt: skip
    matches = {
        p.spotify_id: TrackMatch(uses[p.spotify_id], "matched", sources=(SOURCE,))  # pyright: ignore[reportArgumentType]
        for p in picks
    }
    return MatchedPool(tuple(picks), matches=matches, candidates=candidates)


def tracks(matched: MatchedPool) -> dict[str, PoolTrack]:
    return {
        p.spotify_id: PoolTrack(p.spotify_id, f"T {p.spotify_id}", "A", p.role, 120.0, 240)
        for p in matched.eligible
    }


LISTED = [sid(f"l{n}") for n in range(8)]


def chosen() -> ChosenList:
    songs = tuple(
        ChosenSong(i, f"T {i}", "A", r, 120.0, 240, True)
        for i, r in zip(LISTED, ROLES, strict=True)
    )
    return ChosenList(songs, 1853, 1800, 9.54, "pick", 0, "")


class Fake:
    """The stage's side effects: the budget row, spotdown's answers and the documents."""

    def __init__(
        self,
        monkeypatch: pytest.MonkeyPatch,
        unusable: set[str],
        unfit: frozenset[str] = frozenset(),
    ) -> None:
        self.unusable = unusable  # songs whose analysis is unusable (residual_too_large)
        self.unfit = unfit  # songs timed approximate that do not fit their slot (too_short)
        self.asked: list[list[str]] = []

        async def open_analysis(_run: object) -> tuple[float, bool, float]:
            return 0.0, False, 0.0

        async def analyse_tracks(
            _s: object, wants: Sequence[Want], _r: int, ended: Ended
        ) -> dict[int, Got]:
            self.asked.append([w.spotify_id for w in wants])
            got = {w.position: Got(reason=w.spotify_id) for w in wants}  # the id, for outcome
            for position, g in got.items():
                await ended(position, g)
            return got

        async def write(_self: object, _positions: object) -> None:  # the marks: no database
            return None

        def outcome_of(_song: object, got: Got, _sections: object) -> SongOutcome | Missing:
            if got.reason in self.unusable:
                return Missing("residual_too_large")
            if got.reason in self.unfit:
                return SongOutcome("spotdown", None, Fit(False, ("too_short",)))
            return SongOutcome("spotdown", None, Fit(True, ()))

        monkeypatch.setattr(pick_analyse.budget, "open_analysis", open_analysis)
        monkeypatch.setattr(pick_analyse, "analyse_tracks", analyse_tracks)
        monkeypatch.setattr(SongMarks, "_write", write)
        monkeypatch.setattr(pick_analyse, "outcome_of", outcome_of)
        monkeypatch.setattr(pick_analyse, "pool_of", lambda m, _map: tracks(m))


class Search:
    """A replacement search: records what it was asked; ``found`` grows the pool once."""

    def __init__(self, found: Sequence[tuple[str, str, str]] = ()) -> None:
        self.found = list(found)
        self.calls: list[tuple[list[str], int]] = []

    async def __call__(self, session: object, roles: Sequence[str], round_no: int) -> Any:
        self.calls.append((list(roles), round_no))
        if not self.found:
            return None
        grown = pool(LISTED, self.found)
        self.found = []
        return Searched(grown, tracks(grown))


RUN: Any = SimpleNamespace(lease=SimpleNamespace(job_id="job-1"))


async def analyse(matched: MatchedPool, search: Search | None, fixed: frozenset[int] = frozenset()):
    return await pick_analyse.analyse_list(RUN, matched, {}, chosen(), fixed, search=search)


async def test_a_missing_song_with_no_spare_asks_for_a_replacement_search(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The #1577 pick: one song ``residual_too_large``, no spare of its role; the search finds one,
    which is analysed in the next round and takes the slot (a recorded swap)."""
    Fake(monkeypatch, {LISTED[2]})
    search = Search(found=[(sid("new-climb"), "climb", "timing")])
    refined, record = await analyse(pool(LISTED), search)
    assert search.calls == [(["climb"], 1)]
    assert refined.songs[2].spotify_id == sid("new-climb")
    swap = record[KEY]["swaps"][0]
    assert (swap["position"], swap["reasons"], swap["round"]) == (2, ["residual_too_large"], 1)
    assert untimed_positions(record) == []


async def test_a_search_that_finds_nothing_leaves_the_song_untimed_with_a_warning(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    Fake(monkeypatch, {LISTED[2]})
    search = Search()
    with caplog.at_level(logging.INFO, logger="classbeat.songs.pick_analyse"):
        refined, record = await analyse(pool(LISTED), search)
    assert len(search.calls) == 1
    assert refined.songs[2].spotify_id == LISTED[2]  # the slot keeps the song as it was chosen
    entry = next(e for e in record[KEY]["songs"] if e["position"] == 2)
    assert entry == {
        "position": 2, "use": "untimed", "reason": "residual_too_large", "warning": True,
    }  # fmt: skip
    assert record[KEY]["swaps"] == []
    (line,) = [r for r in caplog.records if r.getMessage() == "spotdown song analysis"]
    extra = line.__dict__
    assert (extra["stage"], extra["searches"], extra["untimed"]) == ("analyse", 1, 1)
    assert extra["reasons"] == {"residual_too_large": 1}
    assert extra["no_spare_roles"] == {"climb": 1}
    assert extra["spares_left"]["climb"] == 0
    logged = " ".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    assert all(i not in logged for i in LISTED)
    assert "youtube:" not in logged


async def test_without_a_search_the_song_is_untimed_at_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The composer and a list from the user's own playlist have no search."""
    fake = Fake(monkeypatch, {LISTED[2]})
    _, record = await analyse(pool(LISTED), None)
    assert untimed_positions(record) == [2]
    assert len(fake.asked) == 1  # no second round: nothing to analyse


async def test_a_spare_comes_before_the_search(monkeypatch: pytest.MonkeyPatch) -> None:
    Fake(monkeypatch, {LISTED[2]})
    search = Search()
    refined, _ = await analyse(pool(LISTED, [(sid("spare-climb"), "climb", "spare")]), search)
    assert search.calls == []
    assert refined.songs[2].spotify_id == sid("spare-climb")  # an uncertain spare, analysed


async def test_one_untimed_song_more_than_the_bound_is_analysis_failed(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """8 songs: at most 2 untimed; 3 is not a class."""
    Fake(monkeypatch, {LISTED[0], LISTED[2], LISTED[7]})
    with (
        caplog.at_level(logging.INFO, logger="classbeat.songs.pick_analyse"),
        pytest.raises(JobFailure) as failed,
    ):
        await analyse(pool(LISTED), Search())
    assert failed.value.category == "analysis_failed"
    (line,) = [r for r in caplog.records if r.getMessage() == "spotdown song analysis ended"]
    assert (line.__dict__["category"], line.__dict__["untimed"]) == ("analysis_failed", 3)
    assert line.__dict__["reasons"] == {"residual_too_large": 3}


async def test_two_untimed_songs_of_eight_are_a_list(monkeypatch: pytest.MonkeyPatch) -> None:
    Fake(monkeypatch, {LISTED[0], LISTED[7]})
    _, record = await analyse(pool(LISTED), Search())
    assert untimed_positions(record) == [0, 7]


async def test_a_fixed_song_is_never_searched_for_and_one_without_a_source_is_untimed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    Fake(monkeypatch, {LISTED[2]})
    matched = pool(LISTED)
    matches = dict(matched.matches)
    matches[LISTED[5]] = TrackMatch("missing", "not_found")  # stage A gave it no source
    matched = MatchedPool(matched.eligible, matches=matches, candidates=matched.candidates)
    search = Search()
    _, record = await analyse(matched, search, fixed=frozenset({2, 5}))
    assert search.calls == []
    entries = {e["position"]: e for e in record[KEY]["songs"]}
    assert (entries[2]["use"], entries[2]["reason"]) == ("untimed", "residual_too_large")
    assert (entries[5]["use"], entries[5]["reason"]) == ("untimed", "not_found")


async def test_the_rounds_are_shared_so_a_song_missing_after_them_is_untimed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """``MAX_ROUNDS`` in all: with one round, the spare that goes missing in it is untimed."""
    monkeypatch.setattr(song_match_policy, "MAX_ROUNDS", 1)
    spare = sid("spare-climb")
    Fake(monkeypatch, {LISTED[2], spare})
    search = Search()
    refined, record = await analyse(pool(LISTED, [(spare, "climb", "timing")]), search)
    assert search.calls == []
    assert refined.songs[2].spotify_id == spare  # the song in the slot now, untimed
    assert untimed_positions(record) == [2]
    assert record[KEY]["rounds"] == 1


async def test_a_refinement_spare_that_comes_back_missing_puts_the_original_back_warned(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """ADR 0040, the #1577 amendment, item 4.2: song 2 is timed but does not fit (``too_short``);
    its one spare is unusable. The slot is not missing: the original and its outcome go back,
    accepted with a warning, with no search for it, no swap recorded and nothing untimed."""
    spare = sid("spare-climb")
    Fake(monkeypatch, {spare}, unfit=frozenset({LISTED[2]}))
    search = Search(found=[(sid("new-climb"), "climb", "timing")])
    with caplog.at_level(logging.INFO, logger="classbeat.songs.pick_analyse"):
        refined, record = await analyse(pool(LISTED, [(spare, "climb", "timing")]), search)
    assert search.calls == []  # no search, so no pool write
    assert refined.songs[2].spotify_id == LISTED[2]  # the original, back in its slot
    entry = next(e for e in record[KEY]["songs"] if e["position"] == 2)
    assert (entry["use"], entry["warning"]) == ("spotdown", True)
    assert entry["fit"] == {"fits": False, "reasons": ["too_short"]}
    assert record[KEY]["swaps"] == []  # the original is back: no swap to undo
    assert untimed_positions(record) == []
    (line,) = [r for r in caplog.records if r.getMessage() == "spotdown song analysis"]
    assert (line.__dict__["restored"], line.__dict__["searches"]) == (1, 0)


async def test_a_spare_for_a_missing_song_that_is_missing_too_stays_on_the_missing_path(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The other path: song 2 has no timing; its spare comes back missing too. Nothing good was
    swapped out, so the slot goes on to a search, then untimed (never the first song back)."""
    spare = sid("spare-climb")
    Fake(monkeypatch, {LISTED[2], spare})
    search = Search()
    refined, record = await analyse(pool(LISTED, [(spare, "climb", "timing")]), search)
    assert search.calls == [(["climb"], 2)]
    assert untimed_positions(record) == [2]
    assert refined.songs[2].spotify_id == spare
