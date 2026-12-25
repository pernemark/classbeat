"""What ended the songs of the current sketch (#1665): ``fill_songs.ended`` of the class answer.

``fill_songs.failure`` cannot tell a stop from a failure: ``cancelled`` is a fill that the
instructor stopped, and also a fill whose waiting list a swap or change replaced (ADR 0038 section
6), whatever then became of that swap or change. ``ended`` names the work that ended last and how:

- ``work``: ``fill``, or the ``swap`` or ``change`` that replaced its waiting list (which was
  cancelled for it, so the earlier list is gone either way);
- ``how``: ``stopped`` (cancelled while it worked), ``discarded`` (cancelled while its own list
  waited for approval), ``expired`` (its list was not approved in time) or ``failed``.

None when no work ended that way: a job whose list was approved (``phase2`` and ``songs`` tell of
it), or one that completed.
"""

from typing import Final, Literal, cast
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

Work = Literal["fill", "swap", "change"]
How = Literal["stopped", "discarded", "expired", "failed"]


class FillEndedOut(BaseModel):
    work: Work
    how: How


REFUSED: Final = FillEndedOut(work="fill", how="failed")

# The fill and every later swap or change of its sketch, the newest first.
_WORK = text(
    "SELECT j.input ->> 'mode' AS mode, j.state, j.approved_at IS NOT NULL AS approved, "
    "j.approval_revision_id IS NOT NULL AS listed FROM jobs f JOIN jobs j "
    "ON j.owner_id = f.owner_id AND j.class_id = f.class_id AND j.kind = f.kind "
    "WHERE f.owner_id = :owner_id AND f.class_id = :class_id AND f.id = :fill_id "
    "AND (j.id = f.id OR (j.created_at > f.created_at AND j.input ->> 'mode' IN "
    "('swap', 'change') AND j.input ->> 'base_revision_id' = f.input ->> 'base_revision_id')) "
    "ORDER BY j.created_at DESC, j.id LIMIT 1"
)


def how_ended(state: str, *, approved: bool, listed: bool) -> How | None:
    """``listed``: the job stored a list and waited for its approval."""
    if approved:
        return None
    if state == "cancelled":
        return "discarded" if listed else "stopped"
    return cast(How, state) if state in ("failed", "expired") else None


async def fill_ended(db: AsyncSession, ids: dict[str, UUID], fill_id: UUID) -> FillEndedOut | None:
    row = (await db.execute(_WORK, {**ids, "fill_id": fill_id})).first()
    if row is None:
        return None
    how = how_ended(row.state, approved=row.approved, listed=row.listed)
    return None if how is None else FillEndedOut(work=row.mode, how=how)
