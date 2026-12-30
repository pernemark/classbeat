"""The end of a connection against the class delete (ADR 0005 section 2, #1718).

A Disconnect forgets rows of several classes, and the class delete's cascade takes the same rows in
the schema's order. Each pair below is run for real, the Disconnect parked with some of the class's
rows locked until Postgres reports the delete blocked; before #1718 each one deadlocked. The
second part checks every path that forgets a provider's rows, in a pair that deadlocks today or
not: it waits for the owner's lock with no row locked.
"""

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat import connections
from classbeat.connections import forget, player_account
from classbeat.context import UserContext
from classbeat.db import user_session
from ctx import make_context
from jobapi import owner_lock_key
from jobcore import JobsEnv
from jobtools import digest, new_class
from keystools import ring_for
from test_class_delete_lock_order import (  # pyright: ignore[reportPrivateUsage]
    BOUND,
    Parked,
    _delete,
    _race,
    _until_blocked,
)
from test_jobs_discard import _exists, _revision  # pyright: ignore[reportPrivateUsage]

SECRETS: dict[str, dict[str, Any]] = {
    "mowl": {"token": "t"},
    "spotify": {"access_token": "a", "refresh_token": "r", "expires_at": 1.0},
    "swedebeat": {"bearer": "b"},
    "player": {"token": "t"},
}
PUBLIC = {"spotify": {"client_id": "c", "spotify_user_id": "u"}}


def _connect(env: JobsEnv, owner: UUID, provider: str) -> UUID:
    return env.sql(
        "INSERT INTO connections (owner_id, provider, status, public, secret, secret_nonce, "
        "wrapped_dek, dek_nonce, key_id) VALUES (:o, :p, 'connected', "
        """'{"client_id": "c", "spotify_user_id": "u"}', """
        "'\\x00', :n, :w, :n, 'kek-1') RETURNING id",
        o=owner, p=provider, n=bytes(12), w=bytes(48),
    ).scalar_one()  # fmt: skip


def _parked_after(monkeypatch: pytest.MonkeyPatch, statement: object) -> Parked:
    """Park the transaction that ran ``statement``, its rows locked."""
    inside, release = asyncio.Event(), asyncio.Event()
    original = AsyncSession.execute

    async def execute(self: AsyncSession, ran: Any, *args: Any, **kwargs: Any) -> Any:
        result = await original(self, ran, *args, **kwargs)
        if ran is statement:
            inside.set()
            await release.wait()
        return result

    monkeypatch.setattr(AsyncSession, "execute", execute)
    return inside, release


def _rows(env: JobsEnv, owner: UUID, class_id: UUID) -> None:
    """The class's rows that a MOWL and a SwedeBeat Disconnect forget."""
    revision = _revision(env, owner, class_id)
    ids = {"o": owner, "c": class_id}
    env.sql(
        "INSERT INTO saved_workouts (owner_id, class_id, program_id, revision_number, "
        "content_hash, name) VALUES (:o, :c, 1, 1, :h, 'Ride')",
        h=digest("saved"), **ids,
    )  # fmt: skip
    env.sql(
        "INSERT INTO class_outputs (owner_id, class_id, revision_id, output, attempt, state, "
        "detail) VALUES (:o, :c, :r, 'mowl', 1, 'in_doubt', '{}')",
        r=revision, **ids,
    )  # fmt: skip
    env.sql(
        "INSERT INTO preview_sources (owner_id, class_id, reference, sha256, bytes) "
        "VALUES (:o, :c, 'track', :h, 1)",
        h=digest("source"), **ids,
    )  # fmt: skip
    env.sql(
        "INSERT INTO preview_clips (owner_id, class_id, key, start_ms, end_ms, sha256, bytes) "
        "VALUES (:o, :c, :h, 0, 1000, :h, 1)",
        h=digest("clip"), **ids,
    )  # fmt: skip


@pytest.mark.parametrize(
    ("provider", "statement"),
    [("swedebeat", forget.FORGET_PREVIEW[0]), ("mowl", forget.FORGET_MOWL[1])],
    ids=["swedebeat-previews", "mowl-outputs"],
)
async def test_a_disconnect_and_a_class_delete_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, provider: str, statement: object
) -> None:
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    _connect(jenv, owner, provider)
    _rows(jenv, owner, class_id)
    gate = _parked_after(monkeypatch, statement)
    end = lambda: connections.disconnect(jenv.factory, make_context(owner), provider)  # noqa: E731
    ended, deleted = await _race(jenv, gate, end, _delete(jenv, owner, class_id))
    assert (ended, deleted.reason) == (True, None)
    assert not _exists(jenv, class_id)


# --- every path that forgets a provider's rows -------------------------------------------------

Path = Callable[[JobsEnv, UserContext, UUID], Awaitable[Any]]


def _disconnect(provider: str) -> tuple[str, Path]:
    return provider, lambda env, ctx, _: connections.disconnect(env.factory, ctx, provider)


def _reconnect(provider: str) -> tuple[str, Path]:
    async def save(env: JobsEnv, ctx: UserContext, _: UUID) -> UUID:
        ring, engine = await ring_for(env.settings)
        try:
            public = PUBLIC.get(provider)
            secret = SECRETS[provider]
            return await connections.save(env.factory, ring, ctx, provider, secret, public=public)
        finally:
            await engine.dispose()

    return provider, save


async def _wipe(env: JobsEnv, ctx: UserContext, _: UUID) -> list[str]:
    async with user_session(env.factory, ctx) as db:
        return await connections.delete_all_in(db, ctx)


async def _unlink(env: JobsEnv, ctx: UserContext, row: UUID) -> bool:
    link = player_account.PlayerLink(row, 1, None)
    return await player_account.remove_player_link(env.factory, ctx, link)


async def _revoke(env: JobsEnv, ctx: UserContext, _: UUID) -> bool:
    await connections.revoke_pool_consent(env.factory, ctx)
    return True


PATHS: dict[str, tuple[str, Path]] = {
    **{f"disconnect-{p}": _disconnect(p) for p in SECRETS},
    **{f"reconnect-{p}": _reconnect(p) for p in SECRETS},
    "player-unlink": ("player", _unlink),
    "keys-wipe": ("mowl", _wipe),
    "revoke-pool": ("spotify", _revoke),
}


@pytest.mark.parametrize("name", PATHS)
async def test_a_path_that_forgets_rows_takes_the_owners_lock_first(
    jenv: JobsEnv, name: str
) -> None:
    provider, path = PATHS[name]
    owner = jenv.user()
    row = _connect(jenv, owner, provider)
    with jenv.admin.engine.connect() as other:
        other.execution_options(isolation_level="READ COMMITTED")  # the admin engine autocommits
        key = {"key": owner_lock_key(owner)}
        other.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), key)
        task = asyncio.ensure_future(path(jenv, make_context(owner), row))
        try:
            await asyncio.wait_for(_until_blocked(jenv, task), BOUND)
            jenv.sql("SELECT 1 FROM connections WHERE id = :id FOR UPDATE NOWAIT", id=row)
            other.rollback()
            assert await asyncio.wait_for(task, BOUND)
        finally:
            other.rollback()
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
