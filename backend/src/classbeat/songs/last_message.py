"""An approval covers the instructor's last word (ADR 0038 section 8, amendment of 2026-12-25,
#1680): a composer's song list is not approved while a chat message of its class is pending.

``holds`` is read by ``songs.admit.approve_check``, so in the approval's transaction and under the
owner lock that ``classes.pending.store`` takes too. Without that shared lock both transactions
could read "nothing yet" and both commit.

It holds only where one submit call ends the message, so that it never blocks for good:

- a **composer's** list (``fill``, ``swap``, ``change``). There a submit makes the message a change
  that replaces the waiting job, or marks it ``failed``. In any other class the message waits, by
  design, for the version that this very approval leads to, and nothing submits it before;
- while the composer is available to **this user** (``composer.composer_available``). With
  ``composer_flow`` off the submit answers ``feature_off``; with only the plan's coverage lost
  (#1683) no message may change the list and the page keeps it for later. In neither can it be
  sent or taken back, so it would hold the list until it expires.

A ``submitted`` or ``failed`` message never holds. Read-only; nothing here opens a session.
"""

from typing import Final
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat.context import UserContext
from classbeat.design import composer
from classbeat.songs.inputs import DesignWithSongsInput, ReviseSongsInput

MESSAGE_PENDING: Final = "message_pending"

# The class's pending message; the partial unique index of migration 0060 allows one.
PENDING_SQL = text(
    "SELECT 1 FROM class_pending_messages WHERE owner_id = :owner_id AND class_id = :class_id "
    "AND status = 'pending'"
)


async def holds(
    db: AsyncSession,
    ctx: UserContext,
    class_id: UUID,
    given: DesignWithSongsInput | ReviseSongsInput,
) -> bool:
    """Whether a pending message holds the approval of this job's list."""
    if not isinstance(given, DesignWithSongsInput) or not given.composer:
        return False
    ids = {"owner_id": ctx.user_id, "class_id": class_id}
    if (await db.execute(PENDING_SQL, ids)).first() is None:
        return False
    return await composer.composer_available(db, ctx)
