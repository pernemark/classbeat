"""Signing out with a session token that was replaced a short time ago (#1695, ADR 0003 amendment of
2026-12-25): end every session that took its place, so a cookie still on its way to the browser is
dead when it arrives. It signs nobody in and reaches no other session. Used by the sign-out routes
only (``routes``); the table and its rules are in ``replaced_tokens``.
"""

from collections.abc import Awaitable, Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from classbeat.auth.replaced_tokens import end_replacements, replacement_owner
from classbeat.auth.userlock import lock_user
from classbeat.db import system_session

type Record = Callable[[AsyncSession, UUID, UUID], Awaitable[None]]  # user, ended session


async def sign_out_replacements(
    factory: async_sessionmaker[AsyncSession], token: str | None, record: Record
) -> bool:
    """True when it ended a session. ``record`` writes the event of one ended session, for the user
    it belonged to, in the same transaction.

    After a sign-in as somebody else the session is another user's than the token's was, and two
    sign-ins at once can leave one of each. So one transaction per user, each with that user's row
    lock first (ADR 0019 section 6): never two user rows in one, which could deadlock. The lock
    makes a rotation or sign-in under way finish first, and it keeps the order of an account
    deletion (user row, then sessions): the event needs the user row too, so a sign-out that took
    the session first would deadlock with one. A pass that ends nothing lost its session to a
    request that committed meanwhile; the next one sees what that left."""
    ended = False
    while token:
        async with system_session(factory) as db:
            owner = await replacement_owner(db, token)
            if owner is None:
                break
            await lock_user(db, owner)
            for session_id in await end_replacements(db, token, owner):
                await record(db, owner, session_id)
                ended = True
    return ended
