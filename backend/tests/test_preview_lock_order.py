"""The audition's sources and clips (ADR 0005 section 2, #1718): every transaction that deletes both
deletes its sources first and has the owner's row alone, and the hourly purge takes the owner's lock
in each pass. (The size cap against a cascade in another order: ``test_owner_alone_fences.py``.)

Each pair is run for real (``_race``): one side parked with a row locked until Postgres reports the
other one blocked. With the purge's passes in one transaction it held a clip and then asked for a
source, and deadlocked with each of the others.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable, Iterator
from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import text

from classbeat import connections
from classbeat.auth import purge as hourly
from classbeat.jobs import Lease, fenced_session
from classbeat.preview import purge, render_kind, storage
from ctx import make_context
from jobapi import owner_lock_key
from jobcore import JobsEnv
from jobtools import digest, new_class
from test_class_delete_lock_order import (  # pyright: ignore[reportPrivateUsage]
    BOUND,
    _delete,
    _race,
    _render,
    _until_blocked,
)
from test_disconnect_lock_order import _connect, _parked_after  # pyright: ignore[reportPrivateUsage]

ROOMY = storage.DEFAULT_OWNER_MAX_BYTES
FULL = 1  # bytes: less than any row here, so every row is over the cap


@pytest.fixture
def root(tmp_path: Path) -> Iterator[Path]:
    directory = tmp_path / "preview"
    directory.mkdir(mode=0o700)
    storage.configure(directory)
    yield directory
    storage.configure(None)


def _audition(env: JobsEnv) -> tuple[UUID, UUID]:
    """A class with an idle clip and a source used just now, neither with a file."""
    owner = env.user()
    class_id = new_class(env.admin, owner)
    env.sql(
        "INSERT INTO preview_sources (owner_id, class_id, reference, sha256, bytes) "
        "VALUES (:o, :c, 'track', :h, 10)",
        o=owner, c=class_id, h=digest("source"),
    )  # fmt: skip
    env.sql(
        "INSERT INTO preview_clips (owner_id, class_id, key, start_ms, end_ms, sha256, bytes, "
        "last_used_at) VALUES (:o, :c, :h, 0, 1000, :h, 10, now() - interval '30 days')",
        o=owner, c=class_id, h=digest("clip"),
    )  # fmt: skip
    return owner, class_id


def _left(env: JobsEnv, owner: UUID) -> tuple[int, int]:
    count = "SELECT count(*) FROM {} WHERE owner_id = :o"
    return tuple(  # pyright: ignore[reportReturnType]
        env.sql(count.format(table), o=owner).scalar_one()
        for table in ("preview_sources", "preview_clips")
    )


def _purge(env: JobsEnv, owner: UUID) -> Callable[[], Awaitable[dict[str, int]]]:
    return lambda: hourly._purge_preview(env.factory, [make_context(owner)])  # pyright: ignore[reportPrivateUsage]


def _end(env: JobsEnv, owner: UUID) -> Callable[[], Awaitable[bool]]:
    _connect(env, owner, "swedebeat")
    return lambda: connections.disconnect(env.factory, make_context(owner), "swedebeat")


def _store(env: JobsEnv, owner: UUID, root: Path) -> Callable[[], Awaitable[int]]:
    """The last transaction of a render of another class: its clip, then the size cap."""
    class_id = new_class(env.admin, owner)
    lease = Lease(_render(env, owner, class_id), 1, make_context(owner))
    clip = root / f"{uuid.uuid4()}.mp3"
    clip.write_bytes(b"0123456789")
    given = render_kind.PreviewRenderInput(
        preview_class_id=class_id, start_ms=0, end_ms=1000, key=digest("rendered").hex()
    )
    kept = render_kind._Kept()  # pyright: ignore[reportPrivateUsage]
    store = render_kind._store(given, clip, digest("mp3").hex(), kept)  # pyright: ignore[reportPrivateUsage]

    async def run() -> int:
        async with fenced_session(env.factory, lease, alone=True) as fs:
            await store(fs)
        return len(kept.evicted)

    return run


@pytest.mark.parametrize("cap", [FULL, ROOMY], ids=["over-the-cap", "file-missing"])
@pytest.mark.parametrize("other", ["disconnect", "class-delete"])
async def test_the_purge_and_the_other_side_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, root: Path, cap: int, other: str
) -> None:
    storage.configure(root, cap)
    owner, class_id = _audition(jenv)
    second = _end(jenv, owner) if other == "disconnect" else _delete(jenv, owner, class_id)
    gate = _parked_after(monkeypatch, purge._IDLE["clips"])  # pyright: ignore[reportPrivateUsage]
    purged, ended = await _race(jenv, gate, _purge(jenv, owner), second)
    assert purged["preview_clips"] == 1
    assert ended is True or ended.reason is None
    assert _left(jenv, owner) == (0, 0)


async def test_the_purge_and_a_renders_size_cap_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, root: Path
) -> None:
    storage.configure(root, FULL)
    owner, _ = _audition(jenv)
    gate = _parked_after(monkeypatch, purge._IDLE["clips"])  # pyright: ignore[reportPrivateUsage]
    await _race(jenv, gate, _purge(jenv, owner), _store(jenv, owner, root))
    assert _left(jenv, owner) == (0, 0)


async def test_a_disconnect_and_a_renders_size_cap_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, root: Path
) -> None:
    """The render takes no advisory lock: its last transaction is ``alone`` (``jobs.runner``)."""
    storage.configure(root, FULL)
    owner, _ = _audition(jenv)
    end, store = _end(jenv, owner), _store(jenv, owner, root)
    gate = _parked_after(monkeypatch, purge._BY_ID["sources"])  # pyright: ignore[reportPrivateUsage]
    evicted, ended = await _race(jenv, gate, store, end)
    assert (evicted, ended) == (3, True)
    assert _left(jenv, owner) == (0, 0)


async def test_the_purge_takes_the_owners_lock_in_each_pass(jenv: JobsEnv, root: Path) -> None:
    owner, _ = _audition(jenv)
    ctx = make_context(owner)
    seen: list[str] = []
    for run_pass in purge.PASSES:
        with pytest.MonkeyPatch.context() as patch, jenv.admin.engine.connect() as other:
            patch.setattr(purge, "PASSES", (run_pass,))
            other.execution_options(isolation_level="READ COMMITTED")
            key = {"key": owner_lock_key(owner)}
            other.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), key)
            task = asyncio.ensure_future(
                hourly._purge_preview(jenv.factory, [ctx])  # pyright: ignore[reportPrivateUsage]
            )
            try:
                await asyncio.wait_for(_until_blocked(jenv, task), BOUND)
                for held in ("preview_sources", "preview_clips"):
                    free = f"SELECT 1 FROM {held} WHERE owner_id = :o FOR UPDATE NOWAIT"  # noqa: S608
                    jenv.sql(free, o=owner)
                other.rollback()
                await asyncio.wait_for(task, BOUND)
                seen.append(run_pass.__name__)
            finally:
                other.rollback()
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
    assert len(seen) == 3
