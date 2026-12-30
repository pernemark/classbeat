"""The class delete against the user's actions that lock another row of the class and then need the
class itself or a second row of it (ADR 0005 section 2, #1687): both take the owner's lock first,
so both end. Each action is parked with its row locked until Postgres reports the delete blocked;
without the owner's lock at the front of either one the pair deadlocks. The races of the jobs
themselves are in ``test_class_delete_lock_order.py``, whose helpers this uses."""

import asyncio
import uuid
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text

from classbeat.classes import pending_submit, preview_sessions, removal, studio_output_actions
from classbeat.operations import OPERATION_KINDS, OperationKind, Reconciliation
from classbeat.operations import user as operations
from classbeat.operations.kinds import OperationKinds
from classbeat.swedebeat_studio import outputs_rows
from cliptools import get_clip, new_session, volume_fixture  # noqa: F401 - a fixture
from ctx import make_context
from jobcore import JobsEnv
from jobtools import digest, new_class
from sketchtools import SketchEnv
from studiooutputs import renders_fixture  # noqa: F401 - a fixture
from studiotools import StudioEnv
from test_auth_reset_races import parked
from test_class_delete_lock_order import (
    Parked,
    _race,  # pyright: ignore[reportPrivateUsage]
)
from test_jobs_discard import _exists, _revision  # pyright: ignore[reportPrivateUsage]
from test_pending_messages import send, submit
from test_swedebeat_studio_design import (  # pyright: ignore[reportPrivateUsage]
    analysed,  # noqa: F401 - the autouse stand-in of the sandboxed child
    designed,
    spotdown,  # noqa: F401 - the fake spotdown that stand-in answers from
)

SPOTIFY_CREATE = "spotify_create_playlist"


def _delete(env: Any, owner: UUID, class_id: UUID) -> Any:
    ctx = make_context(owner)
    return lambda: removal.delete(env.factory, ctx, class_id, confirm_uncertain=True)


def _owner(env: JobsEnv, class_id: UUID) -> UUID:
    return env.sql("SELECT owner_id FROM classes WHERE id = :c", c=class_id).scalar_one()


@pytest.mark.usefixtures("spotdown_slot_by_default", "volume", "renders")
async def test_a_clip_request_and_a_class_delete_both_end(
    studio: StudioEnv, jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    rider, class_id, _, _ = await designed(studio)
    session = await new_session(rider, class_id)
    gate = parked(monkeypatch, preview_sessions, "locked")
    ask = lambda: get_clip(rider, class_id, session)  # noqa: E731
    delete = _delete(jenv, _owner(jenv, class_id), class_id)
    asked, deleted = await _race(jenv, gate, ask, delete)
    assert (asked.status_code, deleted.reason) == (202, None), asked.text
    assert not _exists(jenv, class_id)


async def test_a_pending_submit_and_a_class_delete_both_end(
    skenv: SketchEnv, jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    class_id, _ = await skenv.sketched()
    message = uuid.uuid4()
    assert (await send(skenv, class_id, message)).status_code == 201
    gate = parked(monkeypatch, pending_submit._Hold, "before")  # pyright: ignore[reportPrivateUsage]
    delete = _delete(jenv, _owner(jenv, class_id), class_id)
    made, deleted = await _race(jenv, gate, lambda: submit(skenv, class_id, message), delete)
    assert (made.status_code, deleted.reason) == (201, "class_busy"), made.text
    assert _exists(jenv, class_id)


# --- the external operations of a class -------------------------------------------------------


def _operation(env: JobsEnv, owner: UUID, class_id: UUID, kind: str, state: str, key: str) -> UUID:
    return env.sql(
        "INSERT INTO external_operations (owner_id, class_id, kind, idempotency_key, "
        "request_hash, state, lease_version, pending_at) VALUES (:o, :c, :kind, :key, :h, :s, 1, "
        "now() - interval '1 day') RETURNING id",
        o=owner, c=class_id, kind=kind, key=key, h=digest("op"), s=state,
    ).scalar_one()  # fmt: skip


def _found(gate: Parked) -> OperationKind:
    """A kind whose check finds the write, parked before its ``on_succeeded`` takes the key share
    an insert of a row of the class takes (``saved_workouts``, ``class_playlists``)."""
    inside, release = gate

    async def reconcile(_: object) -> Reconciliation:
        return Reconciliation("succeeded", "777")

    async def on_succeeded(db: Any, _: UUID, operation: Any) -> None:
        inside.set()
        await release.wait()
        ids = {"c": operation.class_id}
        await db.execute(text("SELECT 1 FROM classes WHERE id = :c FOR KEY SHARE"), ids)

    return OperationKind(SPOTIFY_CREATE, reconcile, on_succeeded)


async def test_a_check_again_and_a_class_delete_both_end(jenv: JobsEnv) -> None:
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    op = _operation(jenv, owner, class_id, SPOTIFY_CREATE, "uncertain", f"{uuid.uuid4()}:final")
    gate = asyncio.Event(), asyncio.Event()
    kinds = OperationKinds()
    kinds.register(_found(gate))
    ctx = make_context(owner)
    check = lambda: operations.check_again(jenv.factory, None, ctx, op, kinds=kinds)  # noqa: E731
    checked, deleted = await _race(jenv, gate, check, _delete(jenv, owner, class_id))
    assert checked.operation.state == "succeeded"
    assert deleted.reason is None
    assert not _exists(jenv, class_id)


@pytest.fixture
def studio_output(jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch) -> Any:
    """``(output, step, kind, state) -> (owner, class, revision)``: one output in doubt."""

    async def on(_: object) -> bool:
        return True

    monkeypatch.setattr(studio_output_actions, "studio_on", on)

    def make(output: str, step: str, kind: str, state: str) -> tuple[UUID, UUID, UUID]:
        owner = jenv.user()
        class_id = new_class(jenv.admin, owner)
        _revision(jenv, owner, class_id)
        find = "SELECT id FROM class_revisions WHERE class_id = :c"
        revision = jenv.sql(find, c=class_id).scalar_one()
        jenv.sql(
            "INSERT INTO class_outputs (owner_id, class_id, revision_id, output, attempt, state, "
            "detail) VALUES (:o, :c, :r, :output, 1, 'in_doubt', '{}')",
            o=owner, c=class_id, r=revision, output=output,
        )  # fmt: skip
        key = outputs_rows.key(class_id, revision, output, 1, step)
        _operation(jenv, owner, class_id, kind, state, key)
        return owner, class_id, revision

    return make


async def test_a_studio_create_another_and_a_class_delete_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, studio_output: Any
) -> None:
    kind = "swedebeat_merge_publish"
    owner, class_id, revision = studio_output("swedebeat_mix", "merge", kind, "pending")
    gate = parked(monkeypatch, studio_output_actions, "_row")  # the output's row is locked
    ids = make_context(owner), class_id, revision, "swedebeat_mix"
    act = lambda: studio_output_actions.create_another(jenv.factory, *ids)  # noqa: E731
    acted, deleted = await _race(jenv, gate, act, _delete(jenv, owner, class_id))
    assert (acted["state"], deleted.reason) == ("in_doubt", None)
    assert not _exists(jenv, class_id)


async def test_a_studio_check_again_and_a_class_delete_both_end(
    jenv: JobsEnv, studio_output: Any
) -> None:
    output = "spotify_playlist"
    owner, class_id, revision = studio_output(output, "spotify_create", SPOTIFY_CREATE, "uncertain")
    gate = asyncio.Event(), asyncio.Event()
    ids = make_context(owner), class_id, revision, output
    check = lambda: studio_output_actions.check_again(jenv.factory, None, *ids)  # noqa: E731
    original = OPERATION_KINDS.replace(_found(gate))
    try:
        checked, deleted = await _race(jenv, gate, check, _delete(jenv, owner, class_id))
    finally:
        assert original is not None
        OPERATION_KINDS.replace(original)
    assert (checked, deleted.reason) == ("not_found", None)  # the class went before its last step
    assert not _exists(jenv, class_id)
