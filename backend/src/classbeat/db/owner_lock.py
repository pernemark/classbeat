"""The owner's advisory lock (ADR 0005 section 2): the first lock of a transaction that takes it,
before any row. Here rather than in ``classbeat.jobs`` because the connections take it too, and the
jobs import the connections."""

from typing import Final

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat.context import UserContext

# The key's namespace, so it never shares a key with another advisory lock.
OWNER_LOCK_NAMESPACE: Final = "classbeat.jobs.owner:"
_LOCK_OWNER: Final = text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))")


async def lock_owner(db: AsyncSession, ctx: UserContext) -> None:
    """The owner's transaction-level advisory lock, held until the caller's transaction ends."""
    await db.execute(_LOCK_OWNER, {"key": f"{OWNER_LOCK_NAMESPACE}{ctx.user_id}"})
