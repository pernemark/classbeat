"""The worker's transactions that change rows of several classes, or end the job, have the owner's
row to themselves (``fenced_session(alone=True)``, ADR 0005 section 2, #1717).

Pairs run for real and deadlocked before: the Spotify pool's operations against the delete of
another class, a render's size cap against a class delete whose cascade takes the clips first, as a
restored dump may have it, and two jobs that each refresh an expired map the other then deletes.
Then every such transaction, and the start of a link flow, is checked to wait for the owner's row.
The hourly purge goes on with the next owner after a lock timeout or a deadlock, and the orphan rule
never waits.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable, Iterator
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from mowl import track
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat.auth import purge as hourly
from classbeat.connections import OpenConnection
from classbeat.connections.player_flows import create_link_flow
from classbeat.connections.spotify_flows import create_flow
from classbeat.context import UserContext
from classbeat.design import mix_cache, track_cache
from classbeat.design.mix_cache import MixAnalysis, Timing
from classbeat.design.track_cache import TrackMap
from classbeat.jobs import JobFailure, JobRun, Lease, runner
from classbeat.jobs.queue import Claimed
from classbeat.operations import orphans, protocol
from classbeat.operations.requests import OperationRequest
from classbeat.playlists import pool, replace
from classbeat.preview import purge, render_kind, sources, storage
from ctx import make_context
from fktools import created_last
from jobapi import owner_lock_key
from jobcore import JobsEnv
from jobtools import digest, new_class, new_job
from test_account_delete_lock_order import FLOW, SPOTIFY_FLOW
from test_class_delete_lock_order import (  # pyright: ignore[reportPrivateUsage]
    BOUND,
    Parked,
    _delete,
    _race,
    _render,
    _until_blocked,
)
from test_disconnect_lock_order import (  # pyright: ignore[reportPrivateUsage]
    _connect,
    _parked_after,
)
from test_jobs_discard import _exists  # pyright: ignore[reportPrivateUsage]

PLAYLIST = "3" * 22
ENDED = {"state": "completed", "finished_at": "2026-01-01"}


class _NoInput(BaseModel):
    pass


@pytest.fixture(autouse=True)
def root(tmp_path: Path) -> Iterator[Path]:
    directory = tmp_path / "preview"
    directory.mkdir(mode=0o700)
    storage.configure(directory, 1)  # one byte: every row is over the cap
    yield directory
    storage.configure(None)


def _run(env: JobsEnv, owner: UUID, class_id: UUID) -> JobRun:
    lease = Lease(_render(env, owner, class_id), 1, make_context(owner))
    return JobRun(
        env.factory, lease, kind=render_kind.KIND, input=_NoInput(), attempt=1, approved=False,
        lease_seconds=60, shutdown=asyncio.Event(),
    )  # fmt: skip


def _operation(env: JobsEnv, owner: UUID, job: UUID | None, kind: str, **more: Any) -> UUID:
    values = {"class_id": None, "state": "failed", **more}
    return env.sql(
        "INSERT INTO external_operations (owner_id, job_id, class_id, kind, idempotency_key, "
        "request_hash, state, lease_version) "
        "VALUES (:o, :j, :class_id, :k, :key, :h, :state, 1) RETURNING id",
        o=owner, j=job, k=kind, key=uuid.uuid4().hex, h=digest("op"), **values,
    ).scalar_one()  # fmt: skip


# --- pairs, run for real -----------------------------------------------------------------------


def _pool_gone(
    env: JobsEnv, monkeypatch: pytest.MonkeyPatch, run: JobRun
) -> Callable[[], Awaitable[Any]]:
    """The pool's replace, told by Spotify that the playlist is gone."""
    pool_id = env.sql(
        "INSERT INTO spotify_pool (owner_id, spotify_user_id, playlist_id, consent_version) "
        "VALUES (:o, 'user-a', :p, 1) RETURNING id",
        o=run.lease.owner_id, p=PLAYLIST,
    ).scalar_one()  # fmt: skip

    async def key(*_: Any) -> str:
        return replace.pool_key(run.lease.job_id, digest("list"))

    async def gone(*_: Any) -> None:
        raise JobFailure("pool_missing")

    monkeypatch.setattr(pool, "write_key", key)
    monkeypatch.setattr(replace, "replace", gone)
    ring: Any = None
    opened: OpenConnection = None  # pyright: ignore[reportAssignmentType] - only the guard reads it
    row = pool.Pool(pool_id, PLAYLIST, "user-a")
    return lambda: pool.replace_pool(run, ring, opened, row, PLAYLIST, ("1" * 22,))


async def test_a_missing_pool_playlist_and_another_class_delete_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The class's jobs made both pool operations; its cascade clears their ``job_id`` in
    the order of the jobs' rows, the pool deletes the operations in that of the jobs' ids (the index
    ``external_operations_owner_job``). Here one is the reverse of the other."""
    owner = jenv.user()
    doomed = new_class(jenv.admin, owner)
    low, high = sorted((uuid.uuid4(), uuid.uuid4()))
    older, newer = (new_job(jenv.admin, owner, doomed, id=i, **ENDED) for i in (high, low))
    _operation(jenv, owner, newer, "spotify_replace_items")
    second = _operation(jenv, owner, older, "spotify_replace_items")
    forget = _pool_gone(jenv, monkeypatch, _run(jenv, owner, new_class(jenv.admin, owner)))
    with jenv.admin.engine.connect() as other:
        other.execution_options(isolation_level="READ COMMITTED")  # the admin engine autocommits
        lock = text("SELECT 1 FROM external_operations WHERE id = :id FOR UPDATE")
        other.execute(lock, {"id": second})
        tasks = [asyncio.ensure_future(_delete(jenv, owner, doomed)())]
        try:
            await asyncio.wait_for(_until_blocked(jenv, tasks[0]), BOUND)
            tasks.append(asyncio.ensure_future(forget()))
            await asyncio.wait_for(_until_blocked(jenv, tasks[1], waiting=2), BOUND)
            other.rollback()
            deleted = await asyncio.wait_for(tasks[0], BOUND)
            with pytest.raises(JobFailure, match="pool_missing"):
                await asyncio.wait_for(tasks[1], BOUND)
        finally:
            other.rollback()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
    assert deleted.reason is None
    assert not _exists(jenv, doomed)
    left = "SELECT count(*) FROM external_operations WHERE owner_id = :o"
    assert jenv.sql(left, o=owner).scalar_one() == 0


def _files(env: JobsEnv, owner: UUID, class_id: UUID) -> None:
    ids = {"o": owner, "c": class_id}
    env.sql(
        "INSERT INTO preview_sources (owner_id, class_id, reference, sha256, bytes) "
        "VALUES (:o, :c, 'track', :h, 10)", h=digest("source"), **ids,
    )  # fmt: skip
    env.sql(
        "INSERT INTO preview_clips (owner_id, class_id, key, start_ms, end_ms, sha256, bytes) "
        "VALUES (:o, :c, :h, 0, 1000, :h, 10)", h=digest("clip"), **ids,
    )  # fmt: skip


def _record(env: JobsEnv, run: JobRun, write: Any) -> Callable[[], Awaitable[Any]]:
    claimed = Claimed(run.lease.job_id, run.lease.owner_id, 1)
    execution = runner.Execution(claimed, lease=run.lease)

    async def record() -> str | None:
        await runner._record(execution, env.factory, write)  # pyright: ignore[reportPrivateUsage]
        return execution.result

    return record


async def test_a_size_cap_and_a_class_delete_that_takes_the_clips_first_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, root: Path
) -> None:
    created_last(jenv, "preview_sources", "classes")
    owner = jenv.user()
    other = new_class(jenv.admin, owner)
    _files(jenv, owner, other)
    run = _run(jenv, owner, new_class(jenv.admin, owner))

    async def write(fs: Any) -> str:
        await purge.cap(fs.db, root, owner)
        return "capped"

    gate = _parked_after(monkeypatch, purge._BY_ID["sources"])  # pyright: ignore[reportPrivateUsage]
    capped, deleted = await _race(
        jenv, gate, _record(jenv, run, write), _delete(jenv, owner, other)
    )
    assert (capped, deleted.reason) == ("capped", None)
    assert not _exists(jenv, other)


def _first_parks_before(monkeypatch: pytest.MonkeyPatch, statement: object) -> Parked:
    """Park only the first transaction that comes to ``statement``, just before it."""
    inside, release = asyncio.Event(), asyncio.Event()
    original = AsyncSession.execute

    async def execute(self: AsyncSession, ran: Any, *args: Any, **kwargs: Any) -> Any:
        if ran is statement and not inside.is_set():
            inside.set()
            await release.wait()
        return await original(self, ran, *args, **kwargs)

    monkeypatch.setattr(AsyncSession, "execute", execute)
    return inside, release


def _opened(env: JobsEnv, owner: UUID, provider: str) -> OpenConnection:
    _connect(env, owner, provider)
    row = env.sql(
        "SELECT id, generation FROM connections WHERE owner_id = :o AND provider = :p",
        o=owner, p=provider,
    ).one()  # fmt: skip
    unused: Any = None  # ``hold`` reads the row, never the credentials
    return OpenConnection(row.id, provider, unused, b"", row.generation)


async def _two_stores(
    env: JobsEnv, gate: Parked, owner: UUID, store: Callable[[JobRun, str], Awaitable[Any]]
) -> None:
    """Two jobs of one owner refresh the expired maps ``a`` and ``b``, one each."""
    one = _run(env, owner, new_class(env.admin, owner))
    env.sql(
        "UPDATE jobs SET idempotency_key = 'the-first-job-0123' WHERE id = :j", j=one.lease.job_id
    )
    two = _run(env, owner, new_class(env.admin, owner))
    await _race(env, gate, lambda: store(one, "a"), lambda: store(two, "b"))


async def test_two_jobs_that_refresh_each_an_expired_track_map_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner = jenv.user()
    opened = _opened(jenv, owner, "swedebeat")
    for name in "ab":
        jenv.sql(
            "INSERT INTO swedebeat_track_maps (owner_id, reference, analyser_version, sha256, "
            "map, provenance, created_at) VALUES (:o, :r, :v, :h, '{}', '{}', "
            "now() - interval '31 days')",
            o=owner, r=name, v=track.TRACK_VERSION, h=digest(name),
        )  # fmt: skip

    async def store(run: JobRun, name: str) -> None:
        analysed = TrackMap(name, digest("new").hex(), {}, cached=False, provenance={})
        await track_cache.store(run, opened, analysed, release_slot=False)

    gate = _first_parks_before(monkeypatch, track_cache._EXPIRE)  # pyright: ignore[reportPrivateUsage]
    await _two_stores(jenv, gate, owner, store)
    left = "SELECT reference FROM swedebeat_track_maps WHERE owner_id = :o ORDER BY 1"
    assert list(jenv.sql(left, o=owner).scalars()) == ["a", "b"]


async def test_two_jobs_that_refresh_each_an_expired_mix_map_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner = jenv.user()
    opened = _opened(jenv, owner, "mowl")
    for name in "ab":
        jenv.sql(
            "INSERT INTO mowl_playlist_links (id, owner_id, source, source_id, playlist_id) "
            "VALUES (gen_random_uuid(), :o, 'swedebeat', :m, 7)", o=owner, m=name,
        )  # fmt: skip
        jenv.sql(
            "INSERT INTO swedebeat_mix_maps (owner_id, mix_id, mowl_connection_id, playlist_id, "
            "name, duration, listed_duration, map, provenance, created_at) "
            "VALUES (:o, :m, :c, 7, 'Mix', 60, 60, '{}', '{}', now() - interval '31 days')",
            o=owner, m=name, c=opened.id,
        )  # fmt: skip

    async def store(run: JobRun, name: str) -> None:
        fresh = MixAnalysis(name, 7, "Mix", 60.0, 60.0, {}, "", cached=False, provenance={})
        await mix_cache.store(run, opened, fresh, opened.id, Timing(1.0, 1.0))

    gate = _first_parks_before(monkeypatch, mix_cache._EXPIRE)  # pyright: ignore[reportPrivateUsage]
    await _two_stores(jenv, gate, owner, store)
    left = "SELECT mix_id FROM swedebeat_mix_maps WHERE owner_id = :o ORDER BY 1"
    assert list(jenv.sql(left, o=owner).scalars()) == ["a", "b"]


# --- every such transaction --------------------------------------------------------------------


async def _nothing(_: Any) -> str:
    return "done"


def _decide(run: JobRun) -> Awaitable[Any]:
    async def refuse(_: AsyncSession) -> bool:
        return False

    request = OperationRequest("mowl_attach_spotify_playlist", "k", b"h" * 32, 1.0, guard=refuse)
    kind: Any = None  # the guard refuses before it is read
    return protocol._decide(run, request, kind)  # pyright: ignore[reportPrivateUsage]


def _keep(run: JobRun, root: Path) -> Awaitable[Any]:
    got = root / "got.mp3"
    got.write_bytes(b"0123456789")
    sha = digest("got").hex()
    return sources._store(run, root, uuid.uuid4(), "t", got, sha)  # pyright: ignore[reportPrivateUsage]


def _touch(run: JobRun, root: Path) -> Awaitable[Any]:
    unused: Any = None  # no source is asked for, so nothing is downloaded
    return sources.gather(run, unused, unused, root, uuid.uuid4(), {}, root)


ALONE: dict[str, Callable[[JobsEnv, JobRun, Path], Awaitable[Any]]] = {
    "the-end-of-an-attempt": lambda env, run, _: _record(env, run, _nothing)(),
    "an-operations-decision": lambda env, run, _: _decide(run),
    "a-stored-source": lambda env, run, root: _keep(run, root),
    "the-used-sources": lambda env, run, root: _touch(run, root),
    "a-spotify-flow": lambda env, run, _: create_flow(env.factory, run.ctx, **SPOTIFY_FLOW),
    "a-player-flow": lambda env, run, _: create_link_flow(env.factory, run.ctx, **FLOW),
}


@pytest.mark.parametrize("name", ALONE)
async def test_the_transaction_waits_for_the_owners_lock_before_its_job(
    jenv: JobsEnv, root: Path, name: str
) -> None:
    """``FOR NO KEY UPDATE``, what ``lock_owner`` takes: a fence that is not alone goes on."""
    owner = jenv.user()
    run = _run(jenv, owner, new_class(jenv.admin, owner))
    with jenv.admin.engine.connect() as other:
        other.execution_options(isolation_level="READ COMMITTED")
        other.execute(text("SELECT 1 FROM users WHERE id = :o FOR NO KEY UPDATE"), {"o": owner})
        task = asyncio.ensure_future(ALONE[name](jenv, run, root))
        try:
            await asyncio.wait_for(_until_blocked(jenv, task), BOUND)
            jenv.sql("SELECT 1 FROM jobs WHERE id = :id FOR UPDATE NOWAIT", id=run.lease.job_id)
        finally:
            other.rollback()
            await asyncio.wait_for(asyncio.gather(task, return_exceptions=True), BOUND)


# --- the purge and the orphan rule -------------------------------------------------------------


def _purgeable(env: JobsEnv, owner: UUID) -> None:
    _files(env, owner, new_class(env.admin, owner))
    env.sql(
        "INSERT INTO player_link_flows (owner_id, state_hash, session_hash, verifier, "
        "redirect_uri, expires_at, used_at) VALUES (:o, :s, :s, :v, 'https://x.test/', "
        "now() + interval '1 minute', now())",
        o=owner, s=digest(str(owner)), v="v" * 43,
    )  # fmt: skip


def _only_the_first_owners_rows_are_left(env: JobsEnv, owners: list[UUID]) -> None:
    for table in ("player_link_flows", "preview_sources", "preview_clips"):
        left = env.sql(f"SELECT owner_id FROM {table} WHERE owner_id = ANY(:o)", o=owners)  # noqa: S608
        assert list(left.scalars()) == [owners[0]], table


async def test_the_purge_goes_on_with_the_next_owner_after_a_lock_timeout(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    owners = [jenv.user(), jenv.user()]
    for owner in owners:
        _purgeable(jenv, owner)
    real = hourly.lock_owner

    async def impatient(db: AsyncSession, ctx: UserContext) -> None:
        await db.execute(text("SET LOCAL lock_timeout = '100ms'"))
        await real(db, ctx)

    monkeypatch.setattr(hourly, "lock_owner", impatient)
    with jenv.admin.engine.connect() as other:
        other.execution_options(isolation_level="READ COMMITTED")
        key = {"key": owner_lock_key(owners[0])}
        other.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), key)
        counts = await hourly.purge_expired(jenv.factory, jenv.settings)
        other.rollback()
    assert counts["player_link_flows"] == 1
    _only_the_first_owners_rows_are_left(jenv, owners)


def _a_step_fails(monkeypatch: pytest.MonkeyPatch, owner: UUID, sqlstate: str) -> None:
    """Every step of ``owner`` ends with ``sqlstate``, raised by Postgres, under the lock."""
    real = hourly.lock_owner

    async def lock(db: AsyncSession, ctx: UserContext) -> None:
        await real(db, ctx)
        if ctx.user_id == owner:
            await db.execute(text(f"DO $$ BEGIN RAISE EXCEPTION SQLSTATE '{sqlstate}'; END $$"))

    monkeypatch.setattr(hourly, "lock_owner", lock)


async def test_the_purge_goes_on_with_the_next_owner_after_a_deadlock(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    owners = [jenv.user(), jenv.user()]
    for owner in owners:
        _purgeable(jenv, owner)
    _a_step_fails(monkeypatch, owners[0], "40P01")
    counts = await hourly.purge_expired(jenv.factory, jenv.settings)
    assert counts["player_link_flows"] == 1
    _only_the_first_owners_rows_are_left(jenv, owners)


async def test_another_database_error_ends_the_purge(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    _a_step_fails(monkeypatch, jenv.user(), "53100")  # disk_full
    with pytest.raises(DBAPIError):
        await hourly.purge_expired(jenv.factory, jenv.settings)


async def test_the_orphan_rule_leaves_a_locked_row_and_marks_the_rest(jenv: JobsEnv) -> None:
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    job = new_job(jenv.admin, owner, class_id, **ENDED)
    held, free = (
        _operation(jenv, owner, job, "mowl_save_workout", class_id=class_id, state="pending")
        for _ in range(2)
    )
    with jenv.admin.engine.connect() as other:
        other.execution_options(isolation_level="READ COMMITTED")
        lock = text("SELECT 1 FROM external_operations WHERE id = :id FOR UPDATE")
        other.execute(lock, {"id": held})
        marked = orphans.resolve_now(jenv.factory, make_context(owner))
        assert await asyncio.wait_for(marked, BOUND) == 1
        other.rollback()
    state = "SELECT state FROM external_operations WHERE id = :id"
    assert jenv.sql(state, id=free).scalar_one() == "uncertain"
    assert jenv.sql(state, id=held).scalar_one() == "pending"
    assert await orphans.resolve_now(jenv.factory, make_context(owner)) == 1
