"""SD-P5 (#1302; ADR 0040 section 9, ADR 0012): the studio's smoke case with **spotdown's maps**:
the same synthetic tracks as ``evals.studio.studio_tracks`` (tempo, downbeat grid, a drop every 16
bars, a quiet and a loud half), written as spotdown ``analysis-v1`` documents of the played bytes
and turned into track maps only through ``studio_map_model.studio_map`` (``timing_class_policy``
path (a), then ``spotdown_map_policy``). The real studio stage designs the class and its mix from
them against the recorded ``FakeProvider`` script and passes every design and studio check, as on
the local maps. No model, no network, no database.

This is the CI fixture run, not the quality gates: the studio gates of plan section 7 on the
owner's real corpus (#1298) come before any default switch."""

import json
from typing import Any

import pytest
from mowl import track

from agentfake import CONFIG, from_dict
from classbeat.agent.studio_mix import StudioTrack
from classbeat.design.track_map_policy import valid_track_map
from classbeat.evals.studio import load_studio_cases, run_studio_case, studio_tracks
from classbeat.spotdown.studio_map_model import StudioMap, stored_timing_class, studio_map
from studiodesigntools import document
from test_evals_studio_smoke import script

CASES = load_studio_cases()


def spotdown_tracks(count: int) -> tuple[StudioTrack, ...]:
    out: list[StudioTrack] = []
    for n, local in enumerate(studio_tracks(count)):
        doc = document(local.music_map, n)
        mapped = studio_map(doc, f"trk-studio-{n:02d}", f"{n:064x}", track.TRACK_VERSION)
        assert isinstance(mapped, StudioMap), mapped
        assert valid_track_map(mapped.track_map, track.TRACK_VERSION)
        assert mapped.provenance["timing"]["class"] == "exact"  # type: ignore[index]
        timing = stored_timing_class(mapped.provenance)
        out.append(StudioTrack(local.title, local.artist, mapped.track_map, timing))
    return tuple(out)


@pytest.mark.parametrize("case", CASES, ids=lambda c: c.name)
async def test_the_case_passes_on_spotdowns_maps(case: Any) -> None:
    tracks = spotdown_tracks(case.music.tracks)
    local = studio_tracks(case.music.tracks)
    for mapped, own in zip(tracks, local, strict=True):  # the same music, as spotdown saw it
        assert mapped.music_map["duration"] == own.music_map["duration"]
        assert mapped.music_map["songs"][0]["bpm"] == own.music_map["songs"][0]["bpm"]
        assert len(mapped.music_map["events"]) == len(own.music_map["events"])
    fake = from_dict(script(case.music.tracks))

    def sent() -> str:
        return json.dumps([repr(s) for s in fake.sent], ensure_ascii=False)

    result = await run_studio_case(case, fake, CONFIG, sent, tracks)
    assert all(t.facts().candidates for t in tracks)  # #1328: the candidates reach the check
    assert '"cut_points"' in sent().replace('\\"', '"')  # and the model, by track index
    assert '"use":"trusted"' in sent().replace('\\"', '"')
    # #1330: the prompt's transition guidance, and the soft checks on spotdown's trusted grid
    # (whole tracks crossfaded over 6 and 8 s: the downbeats do not lock) reach the model as hints
    assert "downbeats_not_locked" in sent()
    assert "downbeats_not_locked: in the crossfade between pieces" in sent()
    # #1372's prompt (a new prompt_version): the mix is a suggestion; exact tracks: no cut hint
    assert "suggestions the instructor may decline" in sent()
    assert "cut_on_inexact_track: pieces" not in sent()
    assert result.outcome == "submitted"
    assert result.passed, [(c.name, c.detail) for c in result.checks if not c.ok]
    assert {c.name for c in result.checks} >= {"mix_order", "mix_windows", "mix_total", "duration"}
