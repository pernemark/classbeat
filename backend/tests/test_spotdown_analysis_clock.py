"""ADR 0040, the #1577 amendment, item 3: the analysis stage's waits (``pick_analyse_batch``) on a
fake clock and a fake spotdown client. Only retry pauses and ``rate_limited`` waits are charged to
``WAIT_SECONDS``; the poll pauses are not, and are bounded by the stall timeout (restarted by every
song's end) and the attempt cap. No network, no database.
"""

from collections.abc import Sequence
from types import SimpleNamespace
from typing import Any

import pytest

from classbeat.jobs import JobFailure
from classbeat.songs import pick_analyse_batch, pick_unavailable
from classbeat.songs.pick_analyse_batch import Got, Want, analyse_tracks
from classbeat.songs.pick_match_batch import Session
from classbeat.spotdown import analysis_clock_policy as clock_policy
from classbeat.spotdown.failure_policy import Pending, TrackFailure
from classbeat.spotdown.match_model import Candidate as Source

SOURCE = Source("youtube:vid00000001", 0.9, "confident", 240.0, 0.0, "ok", None, None)


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class Client:
    """spotdown's single worker: song ``n`` ends (a final failure) at ``ends[n]`` seconds of the
    clock; ``limited``: positions whose first request is ``rate_limited`` for that many seconds."""

    def __init__(self, clock: Clock, ends: Sequence[float], limited: dict[int, float]) -> None:
        self.clock, self.ends, self.limited = clock, list(ends), dict(limited)
        self.calls = 0

    async def start_analysis(self, _scope: object, ref: str, *_a: Any, **_k: Any) -> Any:
        self.calls += 1
        position = int(ref[1:])
        if position in self.limited:
            return TrackFailure("rate_limited", self.limited.pop(position))
        return Pending(ref, "queued")

    async def poll(self, job_id: str) -> Any:
        self.calls += 1
        if self.clock.now >= self.ends[int(job_id[1:])]:
            return TrackFailure("alignment_failed")  # an end: the song is missing
        return Pending(job_id, "running")


def wants(n: int) -> list[Want]:
    return [Want(p, f"SpotifyId{p:013d}", (SOURCE,), 240.0) for p in range(n)]


@pytest.fixture
def made(monkeypatch: pytest.MonkeyPatch) -> list[tuple[float, float]]:
    """Each wait as (seconds, charged); the fake clock moves by the seconds."""
    waits: list[tuple[float, float]] = []

    async def wait(session: Session, seconds: float, charged: float | None = None) -> None:
        cost = seconds if charged is None else charged
        waits.append((seconds, cost))
        session.spent += cost
        session.clock.now += seconds  # pyright: ignore[reportFunctionMemberAccess]

    async def unavailable(_run: object) -> JobFailure:
        return JobFailure("analysis_unavailable")

    monkeypatch.setattr(pick_analyse_batch, "wait", wait)
    monkeypatch.setattr(pick_unavailable, "unavailable", unavailable)
    return waits


async def _noop() -> None:
    return None


def session(clock: Clock, client: Client, *, spent: float = 0.0, elapsed: float = 0.0) -> Session:
    run: Any = SimpleNamespace(lease=SimpleNamespace(job_id="job-1"), checkpoint=_noop)
    s = Session(run, client, spent, clock=clock)  # pyright: ignore[reportArgumentType]
    s.analysing(elapsed)
    return s


async def test_poll_pauses_are_not_charged_only_a_rate_limited_wait_is(
    made: list[tuple[float, float]],
) -> None:
    clock = Clock()
    client = Client(clock, [clock.now + 200.0] * 3, {1: 30.0})
    s = session(clock, client)
    got = await analyse_tracks(s, wants(3), 0)
    assert set(got) == {0, 1, 2}
    assert sum(seconds for seconds, _ in made) >= 200.0  # 200 s of polling were waited...
    assert s.spent == 30.0  # ...but only the rate_limited wait was charged
    assert [c for _, c in made if c] == [30.0]


async def test_polling_goes_on_when_the_budget_is_nearly_spent(
    made: list[tuple[float, float]],
) -> None:
    clock = Clock()
    s = session(clock, Client(clock, [clock.now + 120.0], {}), spent=599.0)
    got = await analyse_tracks(s, wants(1), 0)
    assert got[0].reason == "alignment_failed"
    assert s.spent == 599.0


async def test_a_retry_wait_that_does_not_fit_the_budget_is_unavailable(
    made: list[tuple[float, float]],
) -> None:
    clock = Clock()
    s = session(clock, Client(clock, [clock.now + 120.0], {0: 30.0}), spent=590.0)
    with pytest.raises(JobFailure) as failed:
        await analyse_tracks(s, wants(1), 0)
    assert failed.value.category == "analysis_unavailable"
    assert made == []


async def test_fourteen_sequential_35_s_analyses_do_not_stall(
    made: list[tuple[float, float]],
) -> None:
    """spotdown's single worker: one song ends every 35 s; 490 s for the round, never a stall."""
    clock = Clock()
    ends = [clock.now + 35.0 * (n + 1) for n in range(14)]
    s = session(clock, Client(clock, ends, {}))
    got = await analyse_tracks(s, wants(14), 0)
    assert len(got) == 14
    assert clock.now - 1000.0 >= 14 * 35.0
    assert s.spent == 0.0


async def test_a_round_in_which_no_song_ends_for_the_stall_timeout_is_unavailable(
    made: list[tuple[float, float]],
) -> None:
    clock = Clock()
    ends = [clock.now + 30.0, clock.now + 30.0 + clock_policy.STALL_SECONDS + 60.0]
    s = session(clock, Client(clock, ends, {}))
    with pytest.raises(JobFailure) as failed:
        await analyse_tracks(s, wants(2), 0)
    assert failed.value.category == "analysis_unavailable"
    waited = sum(seconds for seconds, _ in made)
    assert waited <= 30.0 + clock_policy.STALL_SECONDS + 30.0  # the clock restarted at the end
    assert clock.now - 1000.0 > 30.0 + clock_policy.STALL_SECONDS - 31.0  # and ran its course


async def test_the_attempt_cap_ends_the_round_unavailable(
    made: list[tuple[float, float]],
) -> None:
    """1450 s of the attempt are spent (earlier rounds, a search): a poll that would pass 1500 s
    is not made, though the round is moving."""
    clock = Clock()
    ends = [clock.now + 20.0 * (n + 1) for n in range(10)]
    s = session(clock, Client(clock, ends, {}), elapsed=1450.0)
    with pytest.raises(JobFailure) as failed:
        await analyse_tracks(s, wants(10), 0)
    assert failed.value.category == "analysis_unavailable"
    assert s.analysis_elapsed() <= clock_policy.ATTEMPT_SECONDS  # never waited past it


async def test_a_request_past_the_attempt_cap_is_not_made(
    made: list[tuple[float, float]],
) -> None:
    clock = Clock()
    client = Client(clock, [clock.now + 10.0], {})
    s = session(clock, client, elapsed=clock_policy.ATTEMPT_SECONDS + 1.0)
    with pytest.raises(JobFailure):
        await analyse_tracks(s, wants(1), 0)
    assert client.calls == 0


async def test_each_song_is_reported_once_as_it_ends(made: list[tuple[float, float]]) -> None:
    """#1665: the caller hears of each end at its time, a song with no source included, and the
    stall clock does not count what the caller does then: it is read after ``ended`` returns. The
    caller takes longer than the stall timeout and the second song ends a few polls later, so a
    clock read before ``ended`` would end the round as stalled."""
    clock = Clock()
    taken = clock_policy.STALL_SECONDS + 60.0
    second = 35.0 + taken + 90.0
    s = session(clock, Client(clock, [clock.now + 35.0, clock.now + second], {}))
    heard: list[tuple[int, float]] = []

    async def ended(position: int, got: Got) -> None:
        heard.append((position, clock.now - 1000.0))
        clock.now += taken if position == 0 else 0.0

    got = await analyse_tracks(s, [*wants(2), Want(2, "x" * 22, ())], 0, ended)
    assert [p for p, _ in heard] == [2, 0, 1]
    assert (heard[0][1], got[2].reason) == (0.0, "no_source")
    assert 35.0 <= heard[1][1] < 100.0
    assert heard[2][1] >= second
    assert set(got) == {0, 1, 2}
