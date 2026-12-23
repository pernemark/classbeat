"""A running class on picked songs, then Change songs (ADR 0018 Amendment 7, issue #1578): the
pick and the song change run as for cycling, on the running design and revise stages, against the
fake Spotify, the fake MOWL and ``FakeProvider``. No network, no real account, no model."""

import json
import logging
from typing import Any

import pytest

from agentfake import SCRIPTS
from classbeat.agent import model_input
from classbeat.agent.running import DESIGN_SYSTEM_PROMPT, REVISE_SYSTEM_PROMPT
from classbeat.design import sport
from classbeat.design.kind import current_runtime
from revisesongtools import changed_waiting, current
from songtools import SongEnv

pytestmark = pytest.mark.usefixtures("songenv")

RUN: dict[str, Any] = {"sport": "running", "length_min": 30, "intensity": "moderate"}


def raw(name: str) -> dict[str, Any]:
    return json.loads((SCRIPTS / f"{name}.json").read_text(encoding="utf-8"))


def stale(caplog: pytest.LogCaptureFixture) -> list[str]:
    """The stale-route warnings' reasons so far; then forget them and that any was warned."""
    found = [r for r in caplog.records if r.getMessage() == "model route stale"]
    reasons = [r.__dict__["reason"] for r in found]
    caplog.clear()
    sport._warned.clear()  # pyright: ignore[reportPrivateUsage]
    return reasons


def sent(songenv: SongEnv) -> str:
    return json.dumps([[str(t) for t in p.sent] for p in songenv.providers[-1:]])


async def test_a_running_class_is_designed_on_picked_songs_and_changes_them(
    songenv: SongEnv,
) -> None:
    rider = await songenv.rider()
    job_id, list_id = await songenv.approved(rider, brief=RUN, title="Tuesday run")
    songenv.script = raw("running_first_draft")
    row = await songenv.run(job_id)
    assert (row.state, row.error_category) == ("completed", None)
    class_id = row.class_id
    base = current(songenv, class_id)
    first = songenv.revision(base)
    assert first.music["song_list_id"] == str(list_id)  # the picked songs are its music
    assert "sport" not in first.content  # a running draft: no cadence, no positions
    assert all("rpm" not in i for s in first.content["segments"] for i in s["intervals"])
    assert DESIGN_SYSTEM_PROMPT[:60] in sent(songenv)  # the running design stage

    # Change songs: phase 1 picks as cycling's does, phase 2 revises on the running stage.
    change_id, new_list, digest = await changed_waiting(songenv, rider, class_id, base)
    assert (await rider.approve(change_id, new_list, digest)).status_code == 200
    songenv.script = raw("running_revise")
    changed = await songenv.run(change_id)
    assert (changed.state, changed.error_category) == ("completed", None)
    revised = songenv.revision(current(songenv, class_id))
    assert (revised.parent_id, revised.music["song_list_id"]) == (base, str(new_list))
    assert all("rpm" not in i for s in revised.content["segments"] for i in s["intervals"])
    told = sent(songenv)
    assert REVISE_SYSTEM_PROMPT[:60] in told  # the running revise stage
    assert model_input.SONGS_CHANGED[:44] in told  # told the songs changed, as cycling


async def test_running_songs_on_an_uncovered_model_are_served_with_the_warning(
    songenv: SongEnv, caplog: pytest.LogCaptureFixture
) -> None:
    """Both song paths of a running class, the first design and Change songs, warn (#1586)."""
    runtime = current_runtime()
    assert runtime is not None
    runtime.models.running_covered = False  # pyright: ignore[reportAttributeAccessIssue]
    rider = await songenv.rider()
    job_id, _ = await songenv.approved(rider, brief=RUN, title="Tuesday run")
    sport._warned.clear()  # pyright: ignore[reportPrivateUsage]
    songenv.script = raw("running_first_draft")
    with caplog.at_level(logging.WARNING, logger=sport.__name__):
        row = await songenv.run(job_id)
        assert (row.state, row.error_category) == ("completed", None)
        assert stale(caplog) == [sport.UNCOVERED]

        base = current(songenv, row.class_id)
        change_id, new_list, digest = await changed_waiting(songenv, rider, row.class_id, base)
        assert (await rider.approve(change_id, new_list, digest)).status_code == 200
        caplog.clear()
        sport._warned.clear()  # pyright: ignore[reportPrivateUsage]
        songenv.script = raw("running_revise")
        changed = await songenv.run(change_id)
        assert (changed.state, changed.error_category) == ("completed", None)
        assert stale(caplog) == [sport.UNCOVERED]
