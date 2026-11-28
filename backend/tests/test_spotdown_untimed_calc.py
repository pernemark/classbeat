"""ADR 0040, the #1577 amendment, items 3 and 4: a song accepted with no timing, as pure code.

- the record's ``untimed`` entry (version 3; a version 2 record still reads), and its strict
  reading (``untimed_positions``, ``song_sections_calc.untimed_at``);
- the bound (``song_untimed_policy``): at most ``max(1, songs // 4)`` and one timed song;
- MOWL's frame only for an untimed track: one span with no sections, stamped ``unusable``
  (``frame_only``), so the design validator refuses a precise cue on it and accepts one only near
  its start or end;
- a kept untimed song is carried into a "Change songs" list and counts to its bound;
- the analysis stage's time bounds (``analysis_clock_policy``).
No network, no database: invented values only.
"""

import uuid
from typing import Any

import pytest
from mowl import spotify

from classbeat.agent import ChosenList
from classbeat.agent import track_timing_calc as tt
from classbeat.agent.choose_songs import ChosenSong
from classbeat.agent.stage import ToolError
from classbeat.agent.timing_gate import refuse_precise
from classbeat.design.revision_spotdown_model import sections_of
from classbeat.jobs import JobFailure
from classbeat.songs import pick_analyse
from classbeat.songs.seed import KeptSong, Seeded
from classbeat.songs.spotdown_carry import timed
from classbeat.spotdown import analysis_clock_policy as clock
from classbeat.spotdown import song_untimed_policy as bound_policy
from classbeat.spotdown.provenance_read_calc import AudioIdentity
from classbeat.spotdown.song_analysis_record_model import (
    KEY,
    Analysed,
    SongOutcome,
    analysis_record,
    timing_marks,
    untimed,
    untimed_positions,
)
from classbeat.spotdown.song_carry_calc import with_kept
from classbeat.spotdown.song_sections_calc import (
    UNTIMED_SOURCE,
    apply_track,
    frame_only,
    untimed_at,
)
from classbeat.spotdown.timing_class_policy import TimingDecision
from classbeat.spotdown.track_fit_policy import Fit

AUDIO = AudioIdentity("a" * 64, "fp", "mp3", 44100.0, 2.0, 240.0, 239.0)
IDS = [f"UntimedSyn{i:012d}" for i in range(4)]


def timed_outcome() -> SongOutcome:
    decision = TimingDecision("approximate", "matched_recording", {"residual_s": 0.3})
    return SongOutcome("spotdown", Analysed("an_1", ("spotdown", "1", None), AUDIO, decision),
                       Fit(True, ()))  # fmt: skip


def record_of(*untimed_at_: int, songs: int = 4) -> dict[str, Any]:
    outcomes = {
        p: untimed("residual_too_large") if p in untimed_at_ else timed_outcome()
        for p in range(songs)
    }
    return analysis_record(outcomes, {}, rounds=1)


# --- the record ----------------------------------------------------------------------------------


def test_an_untimed_entry_has_its_reason_and_a_warning_and_no_analysis() -> None:
    record = record_of(2)[KEY]
    assert record["v"] == 3
    entry = record["songs"][2]
    assert entry == {
        "position": 2, "use": "untimed", "reason": "residual_too_large", "warning": True,
    }  # fmt: skip
    assert untimed_positions(record_of(2)) == [2]
    assert [p for p, _, _ in timing_marks(record_of(2))] == [0, 1, 3]  # never also marked
    assert "reason" not in record["songs"][0]  # a timed song has none


def test_a_version_2_record_still_reads_and_has_no_untimed_song() -> None:
    old = record_of(songs=3)
    old[KEY]["v"] = 2
    assert [p for p, _, _ in timing_marks(old)] == [0, 1, 2]
    assert untimed_positions(old) == []
    forged = record_of(1, songs=3)
    forged[KEY]["v"] = 2  # an untimed use cannot be in a version 2 record: not read
    assert untimed_positions(forged) == []


@pytest.mark.parametrize(
    "change",
    [
        lambda e: e.pop("warning"),
        lambda e: e.update(warning="true"),
        lambda e: e.update(analysis_id="an_9"),  # an untimed song has no analysis
        lambda e: e.update(timing={"class": "approximate"}),
        lambda e: e.update(position=True),
        lambda e: e.update(use="Untimed"),
    ],
)
def test_untimed_positions_are_strict(change: Any) -> None:
    record = record_of(1)
    change(record[KEY]["songs"][1])
    assert untimed_positions(record) == []
    assert untimed_at(record) == frozenset()


def test_a_position_recorded_twice_is_neither_untimed_nor_marked() -> None:
    record = record_of(1)
    record[KEY]["songs"].append(dict(record[KEY]["songs"][1]))
    assert untimed_at(record) == frozenset()
    assert untimed_positions(record) == [1, 1]  # the strict reading of stage D is ``untimed_at``


# --- the bound -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("songs", "most"), [(1, 1), (3, 1), (4, 1), (7, 1), (8, 2), (14, 3), (16, 4), (40, 10)]
)
def test_at_most_a_quarter_of_the_list_is_untimed(songs: int, most: int) -> None:
    assert bound_policy.bound(songs) == most
    assert bound_policy.accepts(most, songs) is (most < songs)
    assert not bound_policy.accepts(most + 1, songs)


def test_a_list_needs_one_timed_song() -> None:
    assert not bound_policy.accepts(1, 1)
    assert bound_policy.accepts(0, 1)
    assert bound_policy.accepts(1, 2)


# --- MOWL's frame only ---------------------------------------------------------------------------


def a_map() -> dict[str, Any]:
    rows = [{"Title": f"Song {i}", "Artist": "Band", "Duration": 240_000, "BPM": 120 + i,
             "SpotifyTrackID": IDS[i]} for i in range(4)]  # fmt: skip
    loud = [-12.0, -4.0, -11.0, -3.0]
    spans = [
        {"start": float(s), "duration": 60.0, "loudness": loud[s // 60]} for s in (0, 60, 120, 180)
    ]
    sections = {i: [dict(x) for x in spans] for i in IDS}
    return spotify.build_map(rows, sections)


def test_an_untimed_track_keeps_the_frame_as_one_span_stamped_unusable() -> None:
    m = a_map()
    out = frame_only(m, 1)
    track = [s for s in out["songs"] if s["track"] == 2]
    assert len(track) == 1  # one span over the whole track: neither spotdown's nor MOWL's
    assert (track[0]["loudness"], track[0]["energy"]) == (None, None)
    assert not [e for e in out["events"] if e["song"] == track[0]["song"] and e["kind"] != "track"]
    framed = {k: v for k, v in out["tracks"][1].items() if k not in (tt.TIMING_KEY, tt.SOURCE_KEY)}
    assert framed == m["tracks"][1]  # the frame: title, artist, BPM, length, id
    assert out["tracks"][1][tt.TIMING_KEY] == "unusable"
    assert out["tracks"][1][tt.SOURCE_KEY] == UNTIMED_SOURCE
    assert tt.classes(out) == {1: "unusable"}  # never read as exact
    assert tt.anchors(out, 1, "unusable") == (track[0]["start"], track[0]["end"])
    others = [s for s in m["songs"] if s["track"] != 2]
    assert [(s["track"], s["start"], s["loudness"]) for s in out["songs"] if s["track"] != 2] == [
        (s["track"], s["start"], s["loudness"]) for s in others
    ]
    assert out["duration"] == m["duration"]


def _fitted(*secs: int) -> dict[str, Any]:
    intervals = [{"sec": sec, "zone": 2, "rpm": [85, 95], "standing": False} for sec in secs]
    return {"segments": [{"name": "Main", "kind": "main", "intervals": intervals}]}


def _untimed_second_track() -> tuple[dict[str, Any], int]:
    """The map with track 2 (index 1) untimed, and where its span starts (whole seconds)."""
    out = frame_only(a_map(), 1)
    (span,) = [s for s in out["songs"] if s["track"] == 2]
    return out, round(span["start"])


def test_a_countdown_on_an_untimed_track_is_refused() -> None:
    """The validator (``timing_gate.refuse_precise``) reads the track as ``unusable``: a
    countdown at its start is a precise cue, refused whatever its place."""
    m, start = _untimed_second_track()
    with pytest.raises(ToolError) as refused:
        refuse_precise(["", "Countdown from five", ""], _fitted(start, 60, 120), m)
    assert "track 1" in " ".join(refused.value.messages)
    assert "unusable" in " ".join(refused.value.messages)


def test_a_section_level_cue_at_an_untimed_tracks_start_is_accepted_and_mid_track_is_not() -> None:
    m, start = _untimed_second_track()
    refuse_precise(["", "Seated climb, build steadily", ""], _fitted(start, 60, 120), m)
    with pytest.raises(ToolError):  # 60 s into the span: no anchor there (no section, no event)
        refuse_precise(["", "", "Seated climb, build steadily"], _fitted(start, 60, 120), m)


def test_a_design_records_only_the_stamped_tracks_and_a_revise_expects_them() -> None:
    m = a_map()
    stamped = m
    decision = TimingDecision("approximate", "matched_recording", {})
    sections = [{"start": 0.0, "duration": 240.0, "loudness": 5.0}]
    for index in (0, 2, 3):
        made = apply_track(stamped, index, decision, "youtube", sections)
        assert made is not None
        stamped = made
    stamped = frame_only(stamped, 1)
    list_id = uuid.uuid4()
    field = sections_of(stamped, list_id)
    assert field is not None
    assert field.tracks == [0, 2, 3]
    assert timed(4, record_of(1)) == field.tracks  # the carry's expectation (``spotdown_carry``)
    assert timed(4, record_of()) == [0, 1, 2, 3]


# --- the carry of a kept untimed song ------------------------------------------------------------


def listed(*new: int) -> list[tuple[str, bool]]:
    return [(IDS[i], i in new) for i in range(4)]


def test_a_kept_untimed_song_is_carried_untimed() -> None:
    parent = record_of(1)
    out = with_kept(analysis_record({}, {}, rounds=0), parent, [(1, IDS[1])], listed())
    assert out[KEY]["songs"] == [{**parent[KEY]["songs"][1], "kept": True}]
    assert untimed_positions(out) == [1]


def _seeded(parent: dict[str, Any], kept: list[int]) -> Seeded:
    songs = tuple(KeptSong(i, IDS[i], "t", "a", "climb", 120.0, 240, None) for i in kept)
    return Seeded(uuid.uuid4(), songs, ("climb",), parent)


def _chosen(*new: int) -> ChosenList:
    songs = tuple(ChosenSong(i, "t", "a", "climb", 120.0, 240, n, None) for i, n in listed(*new))
    return ChosenList(songs, 900, 900, 0, "replace", 0, "")


def test_a_kept_untimed_song_counts_to_the_new_lists_bound() -> None:
    parent = record_of(1)
    own = analysis_record({0: timed_outcome()}, {}, rounds=0)
    carried = pick_analyse.kept_timing(own, _seeded(parent, [1, 2, 3]), _chosen(0))
    assert untimed_positions(carried) == [1]  # one of four: within the bound
    over = analysis_record({0: untimed("no_source")}, {}, rounds=0)
    with pytest.raises(JobFailure) as failed:
        pick_analyse.kept_timing(over, _seeded(parent, [1, 2, 3]), _chosen(0))
    assert failed.value.category == "analysis_failed"


# --- the time bounds -----------------------------------------------------------------------------


def test_the_stall_timeout_restarts_at_every_end() -> None:
    assert clock.STALL_SECONDS == 300.0
    assert not clock.stalled(0.0, 300.0)
    assert clock.stalled(0.0, 300.5)
    assert clock.stalled(290.0, 20.0)
    assert not clock.stalled(35.0, 30.0)  # a song ended 35 s ago: a moving round
    assert not clock.stalled(-5.0, 10.0)


def test_fourteen_sequential_35_s_analyses_never_stall() -> None:
    """spotdown's single worker: one song ends every ~35 s, so the stall clock never passes
    ~35 s plus a poll pause, though the round takes 14 x 35 s = 490 s."""
    since_end, total = 0.0, 0.0
    for _song in range(14):
        for pause in (2.0, 4.0, 8.0, 16.0, 5.0):  # the poll pace until it ends (35 s)
            assert not clock.stalled(since_end, pause)
            since_end += pause
            total += pause
        since_end = 0.0  # it ended: the clock restarts
    assert total == 14 * 35.0
    assert not clock.over_cap(total)


def test_the_attempt_cap_is_25_minutes() -> None:
    assert clock.ATTEMPT_SECONDS == 1500.0
    assert not clock.over_cap(1500.0)
    assert clock.over_cap(1500.1)
    assert clock.over_cap(1490.0, 15.0)  # a wait that would pass it is not made
    assert not clock.over_cap(1400.0, 60.0)


async def test_phase_two_checks_the_untimed_bound_again() -> None:
    """Defence in depth (#1577): a stored record with more untimed songs than the bound (2 of 4:
    the bound is 1) is ``analysis_failed`` in stage D before anything is read (no client is
    made: the netguard would refuse any request)."""
    from types import SimpleNamespace

    from classbeat.songs import phase2_spotdown

    run: Any = SimpleNamespace(lease=SimpleNamespace(job_id="job-1"))
    analysis = {"map": a_map()}
    with pytest.raises(JobFailure) as failed:
        await phase2_spotdown._with_spotdown(run, IDS, record_of(1, 2), analysis)  # pyright: ignore[reportPrivateUsage]
    assert failed.value.category == "analysis_failed"
