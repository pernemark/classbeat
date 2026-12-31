"""What Check again reads for a studio output in doubt (``studio_output_actions.check_again``):
each ``uncertain`` step through its kind's reconciler, and the user's MOWL listing. Also the step
rows and the orphan mark that ``confirm`` and ``create_another`` use."""

from typing import Any

from mowl import api as mowl_api
from sqlalchemy import text

from classbeat.connections import ConnectionFailure, call_opened, open_connection
from classbeat.context import UserContext
from classbeat.crypto.keks import KeyRing
from classbeat.db import user_session
from classbeat.egress import OutboundBlocked
from classbeat.jobs.user import lock_owner
from classbeat.operations import OPERATION_KINDS, ReconcileInput
from classbeat.operations.protocol import RESOLVE, operation_of, reconcile, succeeded
from classbeat.operations.requests import NOT_ACTIONABLE_SQL
from classbeat.studio import mowl_match_policy
from classbeat.swedebeat_studio import outputs_rows
from classbeat.swedebeat_studio.outputs_ops import CONNECTION_CHANGED
from classbeat.swedebeat_studio.outputs_rows import OutputRow

Factory = Any
_COLUMNS = (
    "id, kind, idempotency_key, state, external_id, result, job_id, lease_version, class_id, "
    f"request_context, pending_at, call_ended_at, {NOT_ACTIONABLE_SQL} AS waiting"
)
STEP_ROWS = text(
    f"SELECT {_COLUMNS} FROM external_operations "  # noqa: S608 - constant column list
    "WHERE owner_id = :owner_id AND class_id = :class_id AND idempotency_key = :key"
)
# An orphaned write intent (its holder is no longer running under that token) may have been
# sent: it becomes ``uncertain``, as ``operations.orphans`` does for the class writes.
ORPHAN = text(
    "UPDATE external_operations o SET state = 'uncertain', updated_at = now() "
    "WHERE o.owner_id = :owner_id AND o.class_id = :class_id AND o.idempotency_key = :key "
    "AND o.state = 'pending' AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.owner_id = o.owner_id "
    "AND j.id = o.job_id AND j.state = 'running' AND j.lease_version = o.lease_version)"
)


async def mowl_listing(
    factory: Factory, keyring: KeyRing | None, ctx: UserContext
) -> list[mowl_match_policy.Listed] | None:
    if keyring is None or ctx.connection("mowl") is None:
        return None
    try:
        opened = await open_connection(factory, keyring, ctx, "mowl")
        answer = await call_opened(
            factory, ctx, opened, lambda creds: mowl_api.swedebeat_mixes(creds)
        )
    except (ConnectionFailure, OutboundBlocked):
        return None
    return mowl_match_policy.entries(answer)


async def reconcile_steps(
    factory: Factory, keyring: KeyRing | None, ctx: UserContext, row: OutputRow
) -> dict[str, Any]:
    """Each step in doubt through its reconciler; the ``detail`` patch for the view: an
    inconclusive one's reason (``connection_changed``) as ``check_reason``, never over the
    failure's ``category``, and cleared by a check that does not give it. A ``category`` of
    ``connection_changed`` that an earlier Check again wrote over (before #1117) is cleared
    once a check settles the step."""
    patch: dict[str, Any] = {}
    if row.detail.get("check_reason") is not None:
        patch["check_reason"] = None
    for step, key in outputs_rows.step_keys(row).items():
        params = {"owner_id": ctx.user_id, "class_id": row.class_id, "key": key}
        async with user_session(factory, ctx) as db:
            await db.execute(ORPHAN, params)
            found = (await db.execute(STEP_ROWS, params)).first()
        if found is None or found.state != "uncertain" or found.waiting or step == "merge":
            continue
        kind = OPERATION_KINDS.require(found.kind)
        read = operation_of(found)
        outcome = await reconcile(kind, ReconcileInput(factory, keyring, ctx, read))
        if outcome.outcome == "inconclusive":
            if outcome.reason is not None:
                patch["check_reason"] = outcome.reason
            continue
        if row.detail.get("category") == CONNECTION_CHANGED.reason:
            patch.setdefault("category", None)
        ids = {"id": found.id, "owner_id": ctx.user_id}
        async with user_session(factory, ctx) as db:
            await lock_owner(db, ctx, retryable=False)  # an earlier step may be resolved already
            moved = await db.execute(
                RESOLVE,
                {**ids, "state": outcome.outcome, "external_id": outcome.external_id,
                 "by": "user", "pending_at": read.pending_at},
            )  # fmt: skip
            if moved.first() is not None and outcome.outcome == "succeeded":
                now = (await db.execute(STEP_ROWS, params)).one()
                await succeeded(db, kind, ctx.user_id, operation_of(now))
    return patch
