"""Session tokens that a rotation replaced a short time ago (#1695, ADR 0003 amendment of
2026-12-25 "signing out while a rotation is under way").

A rotation gives the browser a new token in its answer. Until that answer arrives the browser still
sends the old one, so a sign-out or a sign-in then names a session that is gone, and the late cookie
would bring the replacement back. ``replaced_tokens`` holds, for ``REPLACED_FOR``, the SHA-256 of a
replaced token and the session that took its place.

**A row never authenticates anything.** ``resolve_session`` does not read this table, and nothing
here returns more than an id: a replaced token can only *end* the one session that replaced it
(``end_replacement``). ``tests/test_replaced_tokens_guard.py`` holds the callers to a list.

A row goes with its session (``ON DELETE CASCADE``), so whatever ends a session or an account clears
these too. The table has its own ``MetaData``, as ``classbeat.auth.oidc.schema`` has; only this
module names it. Migration ``0086_replaced_tokens`` creates it.
"""

from datetime import timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    LargeBinary,
    MetaData,
    Row,
    Table,
    delete,
    func,
    insert,
    select,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat.auth.keys import token_hash
from classbeat.auth.table_columns import timestamp
from classbeat.auth.tables import sessions

# How late a rotation's answer can still reach the browser: the reverse proxy waits at most 60 s for
# it, and Linux then repeats an unacknowledged packet for about 15 to 18 minutes before it gives the
# connection up (``tcp_retries2``). After that the new cookie cannot arrive any more.
REPLACED_FOR = timedelta(minutes=20)

metadata = MetaData()
# ``sessions`` lives on ``classbeat.auth.tables.metadata``; a stub lets the foreign key resolve.
_sessions = Table("sessions", metadata, Column("id", PG_UUID(as_uuid=True), primary_key=True))
replaced_tokens = Table(
    "replaced_tokens",
    metadata,
    Column("token_hash", LargeBinary, primary_key=True),
    Column(
        "session_id",
        PG_UUID(as_uuid=True),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        nullable=False,
    ),
    timestamp("expires_at", nullable=False),
    CheckConstraint("octet_length(token_hash) = 32", name="replaced_tokens_hash_length"),
    Index("replaced_tokens_session_id_idx", "session_id"),
    Index("replaced_tokens_expires_at_idx", "expires_at"),
)
TABLE_NAMES = ("replaced_tokens",)


async def earlier_tokens(db: AsyncSession, session_id: UUID) -> list[dict[str, Any]]:
    """The rows of a session that is about to be rotated, read before it is deleted (they go with
    it). In a chain of rotations every token leads to the newest session, until its own time."""
    rows = await db.execute(
        select(replaced_tokens.c.token_hash, replaced_tokens.c.expires_at).where(
            replaced_tokens.c.session_id == session_id, replaced_tokens.c.expires_at > func.now()
        )
    )
    return [{"token_hash": row.token_hash, "expires_at": row.expires_at} for row in rows]


async def remember_replaced(
    db: AsyncSession, old_hash: bytes, earlier: list[dict[str, Any]], session_id: UUID
) -> None:
    """``session_id`` took the place of the token with ``old_hash``, and of the ``earlier`` ones."""
    await db.execute(
        insert(replaced_tokens).values(
            token_hash=old_hash, session_id=session_id, expires_at=func.now() + REPLACED_FOR
        )
    )
    if earlier:
        await db.execute(
            insert(replaced_tokens), [{**row, "session_id": session_id} for row in earlier]
        )


async def _replacement(db: AsyncSession, token: str) -> Row[Any, Any] | None:
    """The session that replaced ``token`` and its user, as committed now."""
    return (
        await db.execute(
            select(sessions.c.id, sessions.c.user_id)
            .join(replaced_tokens, replaced_tokens.c.session_id == sessions.c.id)
            .where(
                replaced_tokens.c.token_hash == token_hash(token),
                replaced_tokens.c.expires_at > func.now(),
            )
        )
    ).first()


async def replacement_owner(db: AsyncSession, token: str) -> UUID | None:
    """Whose user row to lock before ``end_replacement``; ``None`` when there is nothing to end."""
    found = await _replacement(db, token)
    return None if found is None else found.user_id


async def end_replacement(db: AsyncSession, token: str | None) -> UUID | None:
    """Delete the session that replaced ``token`` a short time ago and return its id.

    A sign-out holds that user's row lock. A sign-in as somebody else holds only its own user's (two
    such locks could deadlock with a sign-in the other way round), so another rotation can commit
    between the two statements and the delete finds nothing: then look again, now at the session
    that rotation made. Each further pass needs another rotation that committed in between."""
    while token and (found := await _replacement(db, token)) is not None:
        ended = await db.execute(
            delete(sessions).where(sessions.c.id == found.id).returning(sessions.c.id)
        )
        if (row := ended.first()) is not None:
            return row.id
    return None


async def purge_replaced(db: AsyncSession) -> int:
    """The hourly purge: rows past their time (they are ignored from then on in any case)."""
    result = await db.execute(
        delete(replaced_tokens).where(replaced_tokens.c.expires_at <= func.now())
    )
    return int(result.rowcount or 0)  # pyright: ignore[reportAttributeAccessIssue]
