"""What the class answer says of songs that ended (``classes.fill_ended``, #1665): a stopped
search, a list thrown away or expired, and a swap or change that was stopped or failed are told
apart, while ``failure`` stays as older pages read it. Never the network, a real account or a
model."""

import uuid
from typing import Any
from uuid import UUID

import pytest

from classbeat.classes.fill_ended import how_ended
from composertools import ComposerEnv, swap, swap_script
from songtools import Rider, failing_script

pytestmark = pytest.mark.usefixtures("jenv")

STOP = {"only_while_working": True}


async def fill_of(rider: Rider, class_id: UUID) -> dict[str, Any]:
    shown = (await rider.browser.get(f"/api/classes/{class_id}")).json()
    return shown["fill_songs"]


async def cancel(rider: Rider, job_id: UUID, body: Any = None) -> None:
    answer = await rider.browser.post(f"/api/jobs/{job_id}/cancel", body)
    assert answer.status_code == 200, answer.text


async def replaced(cenv: ComposerEnv, how: str) -> tuple[Rider, UUID, UUID, UUID]:
    """A waiting list and the swap or change that replaces it: rider, class, sketch, its job."""
    rider = await cenv.songenv.rider()
    class_id, sketch = await cenv.sketched(rider)
    _, list_id, _ = await cenv.waiting(rider, class_id)
    if how == "swap":
        made = await swap(rider, class_id, list_id)
    else:
        base, message = f"/api/classes/{class_id}/pending-messages", str(uuid.uuid4())
        await rider.browser.post(base, {"message_id": message, "body": "A longer warm-up."})
        made = await rider.browser.post(f"{base}/{message}/submit", None)
    assert made.status_code == 201, made.text
    return rider, class_id, sketch, UUID(made.json()["job_id"])


async def test_a_stopped_search_is_stopped_and_the_next_search_starts_clean(
    cenv: ComposerEnv,
) -> None:
    rider = await cenv.songenv.rider()
    class_id, _ = await cenv.sketched(rider)
    made = await cenv.fill(rider, class_id)
    await cancel(rider, UUID(made.json()["job_id"]), STOP)
    shown = await fill_of(rider, class_id)
    assert (shown["failure"], shown["ended"]) == ("cancelled", {"work": "fill", "how": "stopped"})
    assert (await cenv.fill(rider, class_id, retry=True)).status_code == 201
    again = await fill_of(rider, class_id)
    assert (again["failure"], again["ended"]) == (None, None)


async def test_a_list_thrown_away_or_expired_is_not_a_stopped_search(cenv: ComposerEnv) -> None:
    rider = await cenv.songenv.rider()
    class_id, _ = await cenv.sketched(rider)
    job_id, _, _ = await cenv.waiting(rider, class_id)
    assert (await fill_of(rider, class_id))["ended"] is None
    await cancel(rider, job_id)
    assert (await fill_of(rider, class_id))["ended"] == {"work": "fill", "how": "discarded"}
    cenv.sql("UPDATE jobs SET state = 'expired' WHERE id = :j", j=job_id)
    assert (await fill_of(rider, class_id))["ended"] == {"work": "fill", "how": "expired"}


@pytest.mark.parametrize("work", ["swap", "change"])
async def test_a_swap_or_change_that_ends_is_named_with_how_it_ended(
    cenv: ComposerEnv, work: str
) -> None:
    rider, class_id, sketch, job_id = await replaced(cenv, work)
    live = await fill_of(rider, class_id)
    assert (live["failure"], live["ended"]) == (None, None)
    await cancel(rider, job_id, STOP)
    stopped = await fill_of(rider, class_id)
    assert (stopped["failure"], stopped["ended"]) == ("cancelled", {"work": work, "how": "stopped"})
    assert cenv.current(class_id) == sketch
    # A later search of the same sketch is told by itself, not by the swap or change before it.
    made = await cenv.fill(rider, class_id, retry=True)
    await cancel(rider, UUID(made.json()["job_id"]), STOP)
    assert (await fill_of(rider, class_id))["ended"] == {"work": "fill", "how": "stopped"}


@pytest.mark.parametrize("work", ["swap", "change"])
async def test_a_swap_or_change_that_fails_is_not_told_as_stopped(
    cenv: ComposerEnv, work: str
) -> None:
    rider, class_id, _, job_id = await replaced(cenv, work)
    cenv.songenv.script = failing_script("auth")  # model_config: not retried
    assert (await cenv.songenv.run(job_id)).state == "failed"
    shown = await fill_of(rider, class_id)
    assert (shown["failure"], shown["ended"]) == ("cancelled", {"work": work, "how": "failed"})


async def test_the_newest_swap_tells_and_its_own_list_is_a_list_thrown_away(
    cenv: ComposerEnv,
) -> None:
    rider, class_id, _, first = await replaced(cenv, "swap")
    cenv.songenv.script = swap_script()
    row = await cenv.songenv.run(first)
    assert row.state == "waiting_for_approval", row.error_category
    second = await swap(rider, class_id, row.approval_revision_id)
    assert second.status_code == 201, second.text
    await cancel(rider, UUID(second.json()["job_id"]), STOP)
    assert (await fill_of(rider, class_id))["ended"] == {"work": "swap", "how": "stopped"}
    cenv.sql("DELETE FROM jobs WHERE id = :j", j=UUID(second.json()["job_id"]))
    assert (await fill_of(rider, class_id))["ended"] == {"work": "swap", "how": "discarded"}


def test_an_approved_or_completed_job_did_not_end_its_songs() -> None:
    assert how_ended("cancelled", approved=True, listed=True) is None
    assert how_ended("failed", approved=True, listed=True) is None
    assert how_ended("completed", approved=False, listed=False) is None
