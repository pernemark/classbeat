"""MOWL disconnected halfway through a composer class (#1664): during the song search and with the
songs waiting for approval. The class and its sketch stay, nothing goes to MOWL after the
disconnect, and the user goes on after connecting again. Fakes only."""

import uuid
from typing import Any
from uuid import UUID

import pytest

from classbeat import connections
from classbeat.songs import composer as composer_run
from composertools import ComposerEnv, fill_script
from ctx import make_context
from optools import TOKEN_A
from songtools import Rider

pytestmark = pytest.mark.usefixtures("jenv")


async def _disconnect(cenv: ComposerEnv, rider: Rider) -> None:
    ctx = make_context(rider.user_id)
    assert await connections.disconnect(cenv.songenv.factory, ctx, "mowl")


async def _connect(cenv: ComposerEnv, rider: Rider, token: str) -> UUID:
    env = cenv.songenv
    return await connections.save(
        env.factory, env.ring, make_context(rider.user_id), "mowl", {"token": token}
    )


def _mowl_calls(cenv: ComposerEnv) -> int:
    return len(cenv.songenv.mowl.requests)


async def test_before_the_search_is_claimed(cenv: ComposerEnv) -> None:
    rider = await cenv.songenv.rider()
    class_id, sketch = await cenv.sketched(rider)
    made = await cenv.fill(rider, class_id)
    await _disconnect(cenv, rider)
    calls, writes = _mowl_calls(cenv), cenv.songenv.writes()
    row = await cenv.songenv.run(UUID(made.json()["job_id"]))
    assert (row.state, row.error_category, row.credit_state) == ("failed", "not_connected", "none")
    assert (_mowl_calls(cenv), cenv.songenv.writes()) == (calls, writes)
    assert cenv.current(class_id) == sketch


async def test_in_the_middle_of_the_search(
    cenv: ComposerEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    rider = await cenv.songenv.rider()
    class_id, sketch = await cenv.sketched(rider)
    made = await cenv.fill(rider, class_id)
    pick = composer_run.pick_composer
    seen: list[int] = []

    async def then_disconnect(*args: Any, **more: Any) -> Any:
        found = await pick(*args, **more)
        await _disconnect(cenv, rider)
        seen.append(_mowl_calls(cenv))
        return found

    monkeypatch.setattr(composer_run, "pick_composer", then_disconnect)
    cenv.songenv.script = fill_script()
    row = await cenv.songenv.run(UUID(made.json()["job_id"]))
    assert (row.state, row.error_category, row.credit_state) == ("failed", "not_connected", "none")
    assert [_mowl_calls(cenv)] == seen  # nothing is asked of MOWL after the disconnect
    # The songs may still go to the Spotify working playlist (its own connection and consent hold);
    # no class playlist is made and no list is stored.
    assert cenv.songenv.class_playlists(rider.user_id) == []
    assert row.approval_revision_id is None
    assert cenv.current(class_id) == sketch
    refused = await cenv.fill(rider, class_id, retry=True)
    assert (refused.status_code, refused.json()["detail"]["reason"]) == (409, "not_connected")
    monkeypatch.setattr(composer_run, "pick_composer", pick)
    rider.mowl_connection_id = await _connect(cenv, rider, TOKEN_A)
    again = await cenv.fill(rider, class_id, retry=True)
    assert again.status_code == 201, again.text


async def test_with_the_songs_waiting_for_approval(cenv: ComposerEnv) -> None:
    rider = await cenv.songenv.rider()
    class_id, sketch = await cenv.sketched(rider)
    job_id, revision, digest = await cenv.waiting(rider, class_id)
    await _disconnect(cenv, rider)
    writes = cenv.songenv.writes()
    for _ in range(2):
        refused = await rider.approve(job_id, revision, digest)
        assert (refused.status_code, refused.json()["detail"]["reason"]) == (409, "not_connected")
    row = cenv.songenv.row(job_id)
    assert (row.state, row.approved_at) == ("waiting_for_approval", None)  # the list is kept
    # Connected again it is another connection: the old list is still not approved with it ...
    await _connect(cenv, rider, TOKEN_A)
    refused = await rider.approve(job_id, revision, digest)
    assert (refused.status_code, refused.json()["detail"]["reason"]) == (409, "not_connected")
    assert cenv.songenv.writes() == writes
    assert cenv.current(class_id) == sketch
    # ... and the way on is a change, which replaces it on the connection of now.
    path, message = f"/api/classes/{class_id}/pending-messages", str(uuid.uuid4())
    sent = await rider.browser.post(path, {"message_id": message, "body": "Shorter"})
    assert sent.status_code == 201, sent.text
    made = await rider.browser.post(f"{path}/{message}/submit")
    assert made.status_code == 201, made.text
    assert cenv.songenv.row(job_id).state == "cancelled"


async def test_a_class_begun_without_mowl_searches_only_on_a_press(cenv: ComposerEnv) -> None:
    rider = await cenv.songenv.rider()
    class_id, _ = await cenv.sketched(rider)
    cenv.sql(
        "UPDATE jobs SET input = input || '{\"mowl_connection_id\": null}' WHERE class_id = :c "
        "AND kind = 'interpret_request'",
        c=class_id,
    )
    before = cenv.sql("SELECT count(*) FROM jobs").scalar_one()
    refused = await cenv.fill(rider, class_id)
    assert (refused.status_code, refused.json()["detail"]["reason"]) == (409, "press_needed")
    assert cenv.sql("SELECT count(*) FROM jobs").scalar_one() == before
    made = await rider.browser.post(f"/api/classes/{class_id}/fill-songs", {"press": True})
    assert made.status_code == 201, made.text
    repeated = await cenv.fill(rider, class_id)  # the search it started is the answer, no press
    assert (repeated.status_code, repeated.json()) == (200, made.json())
    again = await cenv.fill(rider, class_id, retry=True)  # "Find songs again" is a press
    assert again.status_code in (200, 201, 409)
    assert again.status_code != 409 or again.json()["detail"]["reason"] == "class_busy"
