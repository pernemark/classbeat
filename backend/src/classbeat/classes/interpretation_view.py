"""What the class page reads of an interpretation (split out of
``classbeat.classes.interpretation``, the code-structure rule "split on touch", #1664).
Reads only; every statement filters on ``owner_id`` as well as running under RLS."""

from dataclasses import dataclass
from uuid import UUID

from classbeat.classes.begun_without_mowl import current_mowl, names_own_music, read_without_mowl
from classbeat.classes.interpretation import DESIGN_JOB, EXISTS, INTERPRET_JOB, Factory, Handoff
from classbeat.context import UserContext, require_context
from classbeat.db import user_session
from classbeat.design import interpretation_row
from classbeat.design.interpret_kind import KIND as INTERPRET_KIND
from classbeat.design.interpretation_row import StoredInterpretation


@dataclass(frozen=True, slots=True)
class View:
    """What the class page reads: the interpretation and the design job of the hand-off, if any
    (none and no revision: the page calls the hand-off again, after a reopened tab)."""

    interpretation: StoredInterpretation
    design: Handoff | None
    playlists_need_mowl: bool = False  # read without MOWL, still none, and the words name music


async def read_view(factory: Factory, ctx: UserContext, class_id: UUID) -> View | str:
    """The view, or ``not_found`` (no such class of the user's) or ``not_ready`` (none stored)."""
    require_context(ctx)
    async with user_session(factory, ctx) as db:
        row = await interpretation_row.read(db, ctx.user_id, class_id)
        if row is None:
            found = await db.execute(EXISTS, {"owner_id": ctx.user_id, "class_id": class_id})
            return "not_ready" if found.first() is not None else "not_found"
        params = {
            "owner_id": ctx.user_id,
            "class_id": class_id,
            "key": interpretation_row.handoff_key(row.job_id),
        }
        job = (await db.execute(DESIGN_JOB, params)).first()
        read = (
            await db.execute(
                INTERPRET_JOB, {**params, "job_id": row.job_id, "kind": INTERPRET_KIND}
            )
        ).scalar_one_or_none()
        connected = await current_mowl(db, ctx)
    design = None if job is None else Handoff(job.id, job.kind, job.state)
    later = (
        connected is None
        and isinstance(read, dict)
        and read_without_mowl(read)
        and names_own_music(str(read.get("request", "")))
    )
    return View(row, design, later)
