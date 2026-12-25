"""Session tokens that were replaced a short time ago (#1695, ADR 0003 amendment of 2026-12-25 "a
replaced token still ends its session").

A rotation and a sign-in give the browser a new token in their answer. Until it arrives the browser
still sends the old one, so a sign-out then names a session that is gone, and the late cookie would
sign the browser in again. ``replaced_tokens`` holds, for ``REPLACED_FOR``, the SHA-256 of a
replaced token, the session that took its place and what replaced it (``kind``).

**A row never authenticates anything.** ``resolve_session`` does not read this table, and nothing
here returns more than ids and hashes: a replaced token can only *end* sessions that took its place.
A sign-out ends them all, whoever they belong to (``end_replacements``). A sign-in ends only what a
rotation made (``end_rotated``): one sent twice with the same old cookie would otherwise end its own
session. ``tests/test_replaced_tokens_guard.py`` holds the callers to a list.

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
    ColumnElement,
    ForeignKey,
    Index,
    LargeBinary,
    MetaData,
    Table,
    Text,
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

# How late the answer with the new cookie can still arrive: an estimate from defaults, not a bound.
# The reverse proxy waits at most 60 s for the web process; Linux then repeats an unacknowledged
# packet until its timeout has passed 924.6 s (``tcp_retries2`` = 15, "13 to 30 minutes" in tcp(7),
# up to about 17.4 with the default longest pause of 120 s). The ADR has the reasoning.
REPLACED_FOR = timedelta(minutes=20)

ROTATION, SIGN_IN = "rotation", "sign_in"  # ``kind``: what replaced the token

metadata = MetaData()
# ``sessions`` lives on ``classbeat.auth.tables.metadata``; a stub lets the foreign key resolve.
_sessions = Table("sessions", metadata, Column("id", PG_UUID(as_uuid=True), primary_key=True))
replaced_tokens = Table(
    "replaced_tokens",
    metadata,
    # Both: two sign-ins sent with one old cookie each make a session that a sign-out must end.
    Column("token_hash", LargeBinary, primary_key=True),
    Column(
        "session_id",
        PG_UUID(as_uuid=True),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("kind", Text, nullable=False),
    timestamp("expires_at", nullable=False),
    CheckConstraint("octet_length(token_hash) = 32", name="replaced_tokens_hash_length"),
    CheckConstraint("kind IN ('rotation', 'sign_in')", name="replaced_tokens_kind_known"),
    Index("replaced_tokens_session_id_idx", "session_id"),
    Index("replaced_tokens_expires_at_idx", "expires_at"),
)
TABLE_NAMES = ("replaced_tokens",)


type Earlier = list[dict[str, Any]]


async def earlier_tokens(db: AsyncSession, session: ColumnElement[bool]) -> Earlier:
    """The rows of the session about to be replaced (``session`` is the condition on ``sessions``),
    read before it is deleted: they go with it. Its replacement takes them over, so in a chain every
    token leads to the newest session, until its own time. A session's rows are written with it and
    never after, so reading them first misses none."""
    rows = await db.execute(
        select(replaced_tokens.c.token_hash, replaced_tokens.c.kind, replaced_tokens.c.expires_at)
        .join(sessions, sessions.c.id == replaced_tokens.c.session_id)
        .where(session, replaced_tokens.c.expires_at > func.now())
    )
    return [dict(row._mapping) for row in rows]


async def remember_rotated(
    db: AsyncSession, old_hash: bytes, earlier: Earlier, session_id: UUID
) -> None:
    """A rotation put ``session_id`` in the place of the token with ``old_hash``. An ``earlier``
    token keeps its kind: one a sign-in replaced stays closed to other sign-ins."""
    await _remember(db, old_hash, ROTATION, earlier, session_id)


async def remember_signed_in(
    db: AsyncSession, old_token: str, earlier: Earlier, session_id: UUID
) -> None:
    """A sign-in put ``session_id`` in the place of ``old_token``, so from now on no other sign-in
    may end it with any of these tokens."""
    rows = [row | {"kind": SIGN_IN} for row in earlier]
    await _remember(db, token_hash(old_token), SIGN_IN, rows, session_id)


async def _remember(
    db: AsyncSession, old_hash: bytes, kind: str, earlier: Earlier, session_id: UUID
) -> None:
    await db.execute(
        insert(replaced_tokens).values(
            token_hash=old_hash,
            session_id=session_id,
            kind=kind,
            expires_at=func.now() + REPLACED_FOR,
        )
    )
    others = [row | {"session_id": session_id} for row in earlier if row["token_hash"] != old_hash]
    if others:
        await db.execute(insert(replaced_tokens), others)


def _led_to(token: str) -> ColumnElement[bool]:
    return (replaced_tokens.c.token_hash == token_hash(token)) & (
        replaced_tokens.c.expires_at > func.now()
    )


async def end_rotated(db: AsyncSession, token: str) -> Earlier | None:
    """For a sign-in: delete the session a rotation put in the place of ``token``. Returns the
    tokens to take over (``remember_signed_in``), ``None`` for a token that was not replaced lately.

    The caller holds the lock of the user who signs in, not of the session's user (two such locks
    could deadlock with a sign-in the other way round). So another rotation can commit between the
    two statements and the delete finds nothing: then look again, now at the session that rotation
    made. Each further pass needs another one that committed in between."""
    rotated = select(replaced_tokens.c.session_id).where(
        _led_to(token), replaced_tokens.c.kind == ROTATION
    )
    while (found := (await db.execute(rotated)).scalars().first()) is not None:
        earlier = await earlier_tokens(db, sessions.c.id == found)
        ended = await db.execute(
            delete(sessions).where(sessions.c.id == found).returning(sessions.c.id)
        )
        if ended.first() is not None:
            return earlier
    # A sign-in replaced it: that session stays, but a sign-out with this token has to end both.
    known = await db.execute(select(replaced_tokens.c.session_id).where(_led_to(token)).limit(1))
    return None if known.first() is None else []


async def replacement_owner(db: AsyncSession, token: str) -> UUID | None:
    """For a sign-out: whose user row to lock before ``end_replacements``. ``None`` when there is
    nothing (left) to end. The sessions can belong to several users: one at a time."""
    return (
        await db.execute(
            select(sessions.c.user_id)
            .join(replaced_tokens, replaced_tokens.c.session_id == sessions.c.id)
            .where(_led_to(token))
            .order_by(sessions.c.user_id)
            .limit(1)
        )
    ).scalar()


async def end_replacements(db: AsyncSession, token: str, user_id: UUID) -> list[UUID]:
    """For a sign-out that holds ``user_id``'s row lock: delete every session of that user that took
    the place of ``token``, and return their ids."""
    led_to = select(replaced_tokens.c.session_id).where(_led_to(token))
    ended = await db.execute(
        delete(sessions)
        .where(sessions.c.user_id == user_id, sessions.c.id.in_(led_to))
        .returning(sessions.c.id)
    )
    return list(ended.scalars())


async def purge_replaced(db: AsyncSession) -> int:
    """The hourly purge: rows past their time (they are ignored from then on in any case)."""
    result = await db.execute(
        delete(replaced_tokens).where(replaced_tokens.c.expires_at <= func.now())
    )
    return int(result.rowcount or 0)  # pyright: ignore[reportAttributeAccessIssue]
