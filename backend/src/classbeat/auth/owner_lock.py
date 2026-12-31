"""The owner's lock (ADR 0005 section 2, "Lock order"; #1687, #1718, #1717): the first lock of a
transaction that takes it, before any other row of the owner. In ``classbeat.auth`` because it
locks the user's row (guard 8); apart from ``owners``, whose ``lock_owner_row`` the maint role
calls: that role may take no advisory lock (guard 11).

Two locks, always both and in this order:

1. the owner's advisory lock, which every other path that calls this takes;
2. the user's row, ``FOR NO KEY UPDATE``. Every account delete locks that row before anything
   else, the operator's too, so none of them runs beside the caller, and it keeps out a worker's
   fence that is ``alone`` (``classbeat.jobs.fence``). The other fences and the foreign key checks
   of the owner's rows only share the row, and are not held up.

Never call it in a transaction that already holds the user's row as shared (a fence,
``hold_owner_row``, an insert of an owned row): two such transactions, or one and an account
delete, would each wait for the other to let go of its share.
"""

from typing import Final

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat.auth.owners import lock_owner_row
from classbeat.context import UserContext

# The key's namespace, so it never shares a key with another advisory lock.
OWNER_LOCK_NAMESPACE: Final = "classbeat.jobs.owner:"
_LOCK_OWNER: Final = text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))")


async def lock_owner(db: AsyncSession, ctx: UserContext) -> None:
    """The owner's advisory lock and then their row, held until the caller's transaction ends."""
    await db.execute(_LOCK_OWNER, {"key": f"{OWNER_LOCK_NAMESPACE}{ctx.user_id}"})
    await lock_owner_row(db, ctx.user_id)
