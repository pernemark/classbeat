"""The reads of a user's connections that open no secret (ADR 0004 section 1): the references for
``UserContext`` and what the account page shows. In ``user_session``, filtered on
``owner_id = ctx.user_id`` as well. ``classbeat.connections.repository`` imports them again."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from classbeat.connections.tables import connections
from classbeat.context import UserContext
from classbeat.db import user_session

Factory = async_sessionmaker[AsyncSession]
_C = connections.c


async def connection_refs(factory: Factory, ctx: UserContext) -> frozenset[tuple[str, UUID]]:
    """The ``(provider, id)`` pairs of the user's rows, for ``UserContext.connections``."""
    async with user_session(factory, ctx) as db:
        return await refs_in(db, ctx)


async def refs_in(db: AsyncSession, ctx: UserContext) -> frozenset[tuple[str, UUID]]:
    rows = await db.execute(select(_C.provider, _C.id).where(_C.owner_id == ctx.user_id))
    return frozenset((row.provider, row.id) for row in rows)


@dataclass(frozen=True, slots=True)
class ConnectionInfo:
    """What the account page shows: never a secret, never ``public``."""

    id: UUID
    provider: str
    status: str
    last_error: str | None
    connected_at: datetime
    last_used_at: datetime | None
    expires_at: datetime | None


_INFO = (
    _C.id,
    _C.provider,
    _C.status,
    _C.last_error,
    _C.connected_at,
    _C.last_used_at,
    _C.expires_at,
)


async def list_connections(factory: Factory, ctx: UserContext) -> list[ConnectionInfo]:
    async with user_session(factory, ctx) as db:
        rows = await db.execute(
            select(*_INFO).where(_C.owner_id == ctx.user_id).order_by(_C.provider)
        )
        return [ConnectionInfo(*row) for row in rows]


async def find(factory: Factory, ctx: UserContext, connection_id: UUID) -> ConnectionInfo | None:
    """The user's connection with this id; another user's id is not found (a 404)."""
    async with user_session(factory, ctx) as db:
        return await find_in(db, ctx, connection_id)


async def find_in(db: AsyncSession, ctx: UserContext, connection_id: UUID) -> ConnectionInfo | None:
    """``find`` inside the caller's ``user_session`` (the jobs API's approve transaction)."""
    row = (
        await db.execute(select(*_INFO).where(_C.id == connection_id, _C.owner_id == ctx.user_id))
    ).first()
    return None if row is None else ConnectionInfo(*row)
