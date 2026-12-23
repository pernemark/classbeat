"""Shared helpers of the studio's design and Spotify sync tests (ADR 0036 sections 1, 4 and 9): the
autouse stand-in of spotdown's analyses (``analysed``), an approved list, its design through the
route, and the studio and ``spotify_sync`` jobs run until they are no longer queued. Fakes only,
never the network. TEST ONLY."""

import asyncio
import copy
from collections.abc import Iterator, Mapping
from typing import Any
from uuid import UUID

import httpx
import pytest

from agentfake import good_draft
from classbeat.design import track_spotdown
from classbeat.jobs import KindRegistry, queue
from classbeat.jobs.runner import Execution, RunConfig, execute
from classbeat.spotdown import studio_tracks_config
from classbeat.spotdown.studio_tracks_config import TracksConfig
from classbeat.swedebeat_studio.design_kind import STUDIO_DESIGN
from classbeat.swedebeat_studio.revise_kind import STUDIO_REVISE
from classbeat.swedebeat_studio.sync_kind import SPOTIFY_SYNC
from pickfake import POOL_14
from songtools import new_key
from spotdownfake import FakeSpotdown, example, spotdown
from studiomaps import track_map
from studiotools import StudioEnv, StudioRider

__all__ = ["spotdown"]  # the fixture ``analysed`` answers from
ALL_POOL = [ref for ref, _ in POOL_14]
LENGTH = 240.0
MIX_8 = {
    "tracks": [{"track": n, "start_sec": 0, "end_sec": LENGTH} for n in (1, 0, 2, 3, 4, 5, 6, 7)],
    "crossfades": [8] * 7,
}
# MIX_8 as whole songs, every crossfade 0: the only form a SwedeBeat playlist without DJ mix may
# bind (ADR 0036 amendment B9, ``mix_not_chosen``).
WHOLE_8 = {**MIX_8, "crossfades": [0] * 7}


def design_script(mix: dict[str, Any], *, note: str | None = None) -> dict[str, Any]:
    submit: dict[str, Any] = {"draft": {"$draft": "good"}, "mix": mix}
    if note is not None:
        submit["note"] = note
    return {
        "model": "fake-model",
        "drafts": {"good": good_draft()},
        "turns": [
            {"calls": [{"name": "get_music", "input": {}, "expect": {"ok": True}}]},
            {"calls": [{"name": "preview_draft", "input": {"draft": {"$draft": "good"}, "mix": mix},
                        "expect": {"ok": True}}]},
            {"calls": [{"name": "submit_draft", "input": submit}]},
        ],
    }  # fmt: skip


def document(local: Mapping[str, Any], n: int) -> dict[str, Any]:
    """spotdown's analysis of the n-th synthetic track: the local map's facts, as analysis-v1."""
    song = local["songs"][0]
    duration, bpm, first = float(local["duration"]), float(song["bpm"]), song["first_downbeat"]
    beat = 60.0 / bpm
    beats = [round(first + beat * k, 4) for k in range(int((duration - first) / beat))]
    half = duration / 2
    doc = copy.deepcopy(example("analysis-v1.minimal.json"))
    doc["analysis_id"] = f"an_studio{n:04d}"
    doc["provenance"]["audio"] |= {"sha256": f"{n:064x}", "file_duration_s": duration}
    doc["signal"] |= {"duration_s": duration, "content_start_s": 0.0, "content_end_s": duration}
    doc["signal"]["silence_regions"] = [  # #1328: a trailing silence, a trusted cut candidate
        {"start_s": duration - 0.5, "end_s": duration, "confidence": 0.9, "method": "measured"}
    ]
    seconds = int(duration)
    doc["signal"]["energy"]["full"]["values"] = [0.2 if t < half else 0.9 for t in range(seconds)]
    doc["tempo"]["bpm"] = bpm
    doc["grid"] = {
        "beats": {"times_s": beats, "confidence": 0.9, "method": "estimated"},
        "downbeats": {"times_s": beats[::4], "confidence": 0.8, "method": "estimated"},
        "phrases": [  # #1328: 8-bar phrases, trusted cut candidates
            {"start_s": t, "end_s": round(t + 8 * 4 * beat, 4), "bars": 8, "confidence": 0.7,
             "method": "estimated"}
            for t in beats[::32]
        ],
    }  # fmt: skip
    doc["structure"]["segments"] = [
        {"id": "s1", "start_s": 0.0, "end_s": half, "boundary_confidence": 0.8,
         "method": "estimated"},
        {"id": "s2", "start_s": half, "end_s": duration, "boundary_confidence": 0.8,
         "method": "estimated"},
    ]  # fmt: skip
    doc["events"] = [
        {"kind": "drop", "start_s": e["t"], "strength": 0.9, "confidence": 0.8,
         "method": "estimated"}
        for e in local["events"]
    ]  # fmt: skip
    return doc


@pytest.fixture(autouse=True)
def analysed(spotdown: FakeSpotdown, monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    """spotdown stood in by the fake: its document of each uploaded track is the 240 s map as
    analysis-v1 (the download from the fake gateway stays real). The list holds the id of every
    document the fake served (one per analysis the design asked for)."""
    seen: list[str] = []
    real = spotdown.analysis

    def analysis(analysis_id: str) -> dict[str, Any]:
        seen.append(analysis_id)
        sha = real(analysis_id)["provenance"]["audio"]["sha256"]
        made = document(track_map(LENGTH), 0)
        made["analysis_id"] = analysis_id
        made["provenance"]["audio"]["sha256"] = sha
        return made

    async def pause(*_args: object) -> None:
        return None

    monkeypatch.setattr(spotdown, "analysis", analysis)
    monkeypatch.setattr(track_spotdown, "pause", pause)
    studio_tracks_config.configure(TracksConfig(b"k" * 32))
    yield seen
    studio_tracks_config.configure(None)


async def run_kind(studio: StudioEnv, job_id: UUID) -> Any:
    """Claim and run the job until it is no longer queued (a requeue for a spotdown slot)."""
    songs = studio.songs
    registry = KindRegistry()
    registry.register(STUDIO_DESIGN)
    registry.register(STUDIO_REVISE)
    for _ in range(12):
        songs.sql("UPDATE jobs SET available_at = now() WHERE id = :id", id=job_id)
        lease = songs.spot.env.settings.job_lease_seconds
        row = await queue.claim(songs.factory, "studio-w", lease, list(registry.names()))
        assert row is not None, "nothing to claim"
        await execute(
            Execution(row),
            songs.factory,
            registry,
            RunConfig(lease_seconds=lease, spotify_calls_per_job=songs.calls_per_job),
            asyncio.Event(),
        )
        if songs.row(job_id).state != "queued":
            break
    return songs.row(job_id)


async def approved(studio: StudioEnv) -> tuple[StudioRider, UUID, UUID]:
    studio.found(*ALL_POOL)
    rider = await studio.rider()
    job_id, list_id, digest = await studio.waiting(rider)
    answer = await rider.browser.approve(job_id, list_id, digest)
    assert answer.status_code == 200, answer.text
    assert (await studio.run(job_id)).state == "completed"
    return rider, studio.songs.row(job_id).class_id, list_id


async def start_design(
    rider: StudioRider, class_id: UUID, list_id: UUID, key: str | None = None
) -> httpx.Response:
    path = f"/api/classes/{class_id}/studio-songs/{list_id}/design"
    return await rider.browser.post(path, {}, {"Idempotency-Key": key or new_key()})


async def designed(
    studio: StudioEnv, mix: dict[str, Any] = MIX_8
) -> tuple[StudioRider, UUID, UUID, Any]:
    rider, class_id, list_id = await approved(studio)
    studio.songs.script = design_script(mix)
    response = await start_design(rider, class_id, list_id)
    assert response.status_code == 201, response.text
    assert response.json()["kind"] == "studio_design"
    row = await run_kind(studio, UUID(response.json()["job_id"]))
    assert (row.state, row.error_category) == ("completed", None)
    current = studio.songs.sql(
        "SELECT current_revision_id, music_source, brief FROM classes WHERE id = :c", c=class_id
    ).one()
    return rider, class_id, list_id, current


async def run_sync(studio: StudioEnv, job_id: UUID) -> Any:
    songs = studio.songs
    songs.sql(  # only this one is claimable now
        "UPDATE jobs SET available_at = now() + interval '1 hour' WHERE kind = 'spotify_sync' "
        "AND state = 'queued' AND id <> :id",
        id=job_id,
    )
    # A sync never takes a spotdown slot (``spotdown_slot_by_default`` would give it one).
    songs.sql(
        "UPDATE jobs SET available_at = now(), spotdown_slot = false WHERE id = :id", id=job_id
    )
    lease = songs.spot.env.settings.job_lease_seconds
    row = await queue.claim(songs.factory, "sync-w", lease, [SPOTIFY_SYNC.name])
    assert row is not None, "nothing to claim"
    assert row.job_id == job_id
    registry = KindRegistry()
    registry.register(SPOTIFY_SYNC)
    await execute(
        Execution(row),
        songs.factory,
        registry,
        RunConfig(lease_seconds=lease, spotify_calls_per_job=songs.calls_per_job),
        asyncio.Event(),
    )
    return songs.row(job_id)
