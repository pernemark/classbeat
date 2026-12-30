"""The end of a connection: Disconnect and ``keys wipe`` (split out of
``classbeat.connections.repository``).

Both forget rows of several classes, so both take the owner's advisory lock before any row, as the
class delete does (ADR 0005 section 2, #1718): its cascade takes the same rows in the schema's
order. Local only: nothing here, nor in what it calls, reaches a provider, so the lock is never held
across a request of this transaction.
"""

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from classbeat.connections.forget import forget_account, forget_every_account
from classbeat.connections.tables import PROVIDERS, connections
from classbeat.context import UserContext
from classbeat.db import user_session
from classbeat.db.owner_lock import lock_owner

Factory = async_sessionmaker[AsyncSession]
_C = connections.c


async def disconnect(factory: Factory, ctx: UserContext, provider: str) -> bool:
    """Delete the row (local only: MOWL has no known revoke endpoint, Spotify no app-side one). For
    MOWL, the user's playlist links and MOWL operations go and the saved workouts are detached in
    the same transaction (ADR 0006 section 3, ADR 0007 section 9); for Spotify the pool consent and
    every Spotify operation go and the class playlists are detached (ADR 0009 section 7)."""
    if provider not in PROVIDERS:
        raise ValueError("unknown provider")
    async with user_session(factory, ctx) as db:
        await lock_owner(db, ctx)  # before every row: ``classbeat.connections.removal``
        # The row lock next: a job's external operation holds it (``hold``) while it writes
        # its ``pending`` row, so a disconnect either waits for that write (and then deletes
        # the row) or commits first (and the job sees the connection gone before any call).
        await db.execute(
            select(_C.id)
            .where(_C.owner_id == ctx.user_id, _C.provider == provider)
            .with_for_update()
        )
        await forget_account(db, ctx, provider)
        result = await db.execute(
            delete(connections)
            .where(_C.owner_id == ctx.user_id, _C.provider == provider)
            .returning(_C.id)
        )
        return result.first() is not None


async def delete_all_in(db: AsyncSession, ctx: UserContext) -> list[str]:
    """For ``keys wipe``: delete every row of the user in the caller's transaction. Returns the
    affected providers (sorted). The MOWL links and operations go and the saved workouts are
    detached too, as on a disconnect, and so does what is kept about the Spotify account (the
    owner and the connection rows locked first, as ``disconnect`` does)."""
    await lock_owner(db, ctx)
    await db.execute(select(_C.id).where(_C.owner_id == ctx.user_id).with_for_update())
    await forget_every_account(db, ctx)
    result = await db.execute(
        delete(connections).where(_C.owner_id == ctx.user_id).returning(_C.provider)
    )
    return sorted(result.scalars().all())
