"""ADR 0040, the #1577 amendment, item 1 (``song_swap_calc``): the match stage's spare margin and
the rule after its rounds. Pure: no I/O."""

import pytest

from classbeat.spotdown.song_swap_calc import Candidate, fills, margin, short, to_replace

ROLES = ("warmup", "build", "climb", "recovery", "sprint", "cooldown")


def cand(n: int, role: str, use: str = "timing") -> Candidate:
    status = {"timing": "matched", "spare": "uncertain", "missing": "uncertain"}[use]
    return Candidate(f"id{n}", role, f"Song {n}", f"Band {n}", use, status, 0.9)  # pyright: ignore[reportArgumentType]


@pytest.mark.parametrize(("slots", "wanted"), [(1, 4), (8, 11), (10, 13), (14, 19), (20, 26)])
def test_the_margin_is_three_or_thirty_percent_of_the_slots(slots: int, wanted: int) -> None:
    assert margin(slots) == wanted


def test_the_incident_pool_of_44_with_18_timing_for_14_slots_is_short() -> None:
    """The pre-production pick of #1577: 44 candidates, 18 timing, 21 uncertain (spares now), 5
    missing; 14 slots. Below the margin of 19: a replacement round runs."""
    need = {"climb": 4, "sprint": 4}  # two per slot of the brief's climbs and sprints
    found = [cand(n, ROLES[n % 6]) for n in range(18)]
    found += [cand(100 + n, ROLES[n % 6], "spare") for n in range(21)]
    found += [cand(200 + n, ROLES[n % 6], "missing") for n in range(5)]
    assert len(found) == 44
    assert short(found, 14, need)
    assert fills(found, 14, need)  # but after the rounds it may go on: it can still fill 14
    one_more = [*found, cand(300, "warmup")]  # 19 timing, every required role with a spare
    assert not short(one_more, 14, need)


def test_each_required_role_needs_one_spare_over_its_slots() -> None:
    need = {"climb": 4}  # 2 climb slots: 3 timing climbs
    base = [cand(n, "warmup") for n in range(20)]
    two = [*base, cand(30, "climb"), cand(31, "climb")]
    assert short(two, 14, need)
    assert not short([*two, cand(32, "climb")], 14, need)
    assert short([*two, cand(32, "climb", "spare")], 14, need)  # a spare does not count


def test_after_the_rounds_a_pool_below_the_margin_goes_on_while_it_can_fill_the_list() -> None:
    need = {"climb": 4}
    pool = [cand(n, "warmup") for n in range(12)] + [cand(20, "climb"), cand(21, "climb")]
    assert short(pool, 14, need)
    assert fills(pool, 14, need)
    assert not fills(pool[1:], 14, need)  # 13: analysis_failed
    assert not fills([*pool[:-1], cand(22, "warmup")], 14, need)  # a climb slot unfilled
    spares = [*pool[:-1], cand(23, "climb", "spare")]
    assert fills(spares, 14, need)  # an uncertain spare may fill a slot
    assert not fills([*pool[:-1], cand(24, "climb", "missing")], 14, need)


def test_a_round_asks_for_the_margin_never_more_than_the_missing() -> None:
    need = {"climb": 4}
    found = [cand(n, "warmup") for n in range(14)] + [cand(20, "climb"), cand(21, "climb")]
    missing = [cand(30 + n, "climb" if n < 2 else "sprint", "missing") for n in range(6)]
    wanted = to_replace(missing, found, 14, need)
    # 16 timing of 19: the climb's spare first, then two others in order
    assert [c.spotify_id for c in wanted] == ["id30", "id31", "id32"]
    assert to_replace([], found, 14, need) == []
