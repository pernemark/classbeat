"""``revise_draft``'s create-time checks (ADR 0007 section 3; the order is in
``classbeat.design.revise``). Moved out of it unchanged (#1664, the code-structure rule "split on
touch"). Reads only, except the user's message, which is inserted with the job."""

import uuid
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat import quota
from classbeat.context import UserContext
from classbeat.design import chat, limits, mixadmit, without_mowl
from classbeat.design.revise_input import ReviseDraftInput
from classbeat.design.revise_sketch import admit_base
from classbeat.jobs.kinds import Admitted, Refused


async def admit(db: AsyncSession, ctx: UserContext, parsed: BaseModel) -> Admitted | Refused:
    if not isinstance(parsed, ReviseDraftInput) or parsed.class_id is None:
        raise ValueError("admit gets this kind's input")
    given, class_id = parsed, parsed.class_id
    state = await chat.create_state(db, ctx.user_id, class_id, given.base_revision_id)
    if not state.exists or state.base_kind != "draft" or state.base_hash is None:
        return Refused("invalid_input")  # a foreign or unknown id answers like any other
    if state.current != given.base_revision_id:
        return Refused("stale_base")
    # A sketch base (ADR 0038), or the music source (#536) and kind (#528) gates, before anything
    # is written (no message, no job). A running class has no gate (#1544).
    sketch, refused = await admit_base(db, ctx, class_id, given.base_revision_id)
    if refused is not None:
        return refused
    if given.mowl_connection_id is None:  # ADR 0043 section 6: a sketch, and who may
        if not sketch:
            return Refused("not_connected")
        refused = await without_mowl.refusal(db, ctx)
        if refused is not None:
            return refused
    chat_limits = limits.current()
    allowed = await chat_limits.policy.limit_for(db, ctx, class_id)
    if state.chat_revisions >= allowed:
        return Refused("revision_limit", {"limit": allowed, "count": state.chat_revisions})
    await quota.check_cost(db, ctx)  # QuotaRefused ``cost``: 409 ``quota`` (ADR 0011 section 4)
    if state.requests >= chat_limits.max_requests:
        return Refused("chat_full", {"limit": chat_limits.max_requests, "count": state.requests})
    if given.mowl_connection_id is not None:  # a sketch has no music source, so no mix
        mix = await mixadmit.admit_class_mix(db, ctx, class_id, given.mowl_connection_id)
        if mix is not None:
            return mix
    message_id = uuid.uuid4()

    async def after_insert(db: AsyncSession, job_id: UUID) -> None:
        try:
            await chat.insert_message(
                db,
                owner_id=ctx.user_id,
                class_id=class_id,
                job_id=job_id,
                role="user",
                body=given.request,
                base_revision_id=given.base_revision_id,
                message_id=message_id,
            )
        except chat.MessageRefused:
            raise RuntimeError("the job is not a job of this class") from None

    fields = {"base_revision_hash": state.base_hash.hex(), "request_message_id": message_id}
    return Admitted({**fields, "sketch_base": True} if sketch else fields, after_insert)
