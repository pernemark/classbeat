"""The lock order of a class and its jobs (ADR 0005 section 2, #1687): the owner, the jobs, the
class.

Each path that holds one of them and may ask for another is run against the class delete,
deterministically (one side parked inside its transaction until Postgres reports the other one
blocked). Both must end without a deadlock (Postgres would end one of them, a 500), with the class
gone whole or kept whole, and no job of it left open by the pair.

Before #1687 the delete took the class first and its jobs by cascade, so each pair deadlocked:

- a repeated cancel of a cancelled first creation (the discard looks at the class, ADR 0039);
- a studio song action on a list whose job has ended (it locks that job, then inserts the next);
- a ``preview_render`` attempt (its class is ``preview_class_id``, so the delete does not see it as
  the class's open job), which re-checks the class under its fence.

The account's deletes take the class before its jobs (the cascade of ``users``) or several jobs
oldest first (``end_jobs``); the owner locks keep the class delete apart from them. The paths that
hold another row of the class are in ``test_class_delete_lock_order_rows.py``.
"""

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text

from classbeat import auth
from classbeat.account import erase
from classbeat.classes import removal
from classbeat.classes.class_sql import LOCK_JOBS
from classbeat.classes.studio_songs import (
    _CancelWaiting,  # pyright: ignore[reportPrivateUsage]
)
from classbeat.db import system_session, user_session
from classbeat.jobs import Lease, fenced_session, service, user
from classbeat.jobs.credits import UnmeteredLedger
from classbeat.jobs.user import NewJob
from classbeat.preview import render_kind
from ctx import make_context
from jobapi import Browser
from jobcore import JobsEnv
from jobtools import digest, new_class, new_job
from test_auth_reset_races import parked
from test_jobs_discard import _exists, _revision  # pyright: ignore[reportPrivateUsage]

BOUND = 20  # seconds: far above a real run, so only a hang or a deadlock reaches it

Parked = tuple[asyncio.Event, asyncio.Event]


async def _until_blocked(env: JobsEnv, task: asyncio.Future[Any], waiting: int = 1) -> None:
    while (
        waiting
        > env.sql(
            "SELECT count(*) FROM pg_stat_activity WHERE usename = 'classbeat_app' "
            "AND wait_event_type = 'Lock'"
        ).scalar_one()
    ):
        assert not task.done(), f"finished without waiting for a lock: {task}"
        await asyncio.sleep(0.01)


async def _race(
    env: JobsEnv,
    gate: Parked,
    first: Callable[[], Awaitable[Any]],
    second: Callable[[], Awaitable[Any]],
) -> list[Any]:
    """``first`` parks inside its transaction, ``second`` starts and blocks on it, then both run."""
    inside, release = gate
    tasks = [asyncio.ensure_future(first())]
    try:
        await asyncio.wait_for(inside.wait(), BOUND)
        tasks.append(asyncio.ensure_future(second()))
        await asyncio.wait_for(_until_blocked(env, tasks[1]), BOUND)
        release.set()
        return await asyncio.wait_for(asyncio.gather(*tasks), BOUND)
    finally:
        release.set()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


def _delete(env: JobsEnv, owner: UUID, class_id: UUID) -> Callable[[], Awaitable[Any]]:
    return lambda: removal.delete(
        env.factory, make_context(owner), class_id, confirm_uncertain=False
    )


def _jobs_left(env: JobsEnv, owner: UUID) -> list[str]:
    return list(env.sql("SELECT state FROM jobs WHERE owner_id = :o", o=owner).scalars())


@pytest.mark.parametrize("cancel_first", [True, False], ids=["cancel-holds", "delete-holds"])
async def test_a_repeated_cancel_and_a_class_delete_both_end(
    browsers: Any, jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, cancel_first: bool
) -> None:
    mine: Browser = await browsers(mowl=False)
    class_id = new_class(jenv.admin, mine.user_id)
    _revision(jenv, mine.user_id, class_id)  # keeps the class at the first cancel
    kind = {"kind": "interpret_request", "credit_state": "none"}
    job_id = new_job(jenv.admin, mine.user_id, class_id, **kind)
    assert (await mine.post(f"/api/jobs/{job_id}/cancel")).json()["state"] == "cancelled"
    assert _exists(jenv, class_id)

    headers = await mine.headers()
    cancel = lambda: mine.client.post(f"/api/jobs/{job_id}/cancel", headers=headers)  # noqa: E731
    delete = lambda: mine.client.delete(f"/api/classes/{class_id}", headers=headers)  # noqa: E731
    if cancel_first:
        gate = parked(monkeypatch, user, "cancel")  # the job row is locked, the class is not
        cancelled, deleted = await _race(jenv, gate, cancel, delete)
    else:
        gate = parked(monkeypatch, removal, "on_class_delete")  # after its locks and checks
        deleted, cancelled = await _race(jenv, gate, delete, cancel)
    assert (cancelled.status_code, deleted.status_code) == (200 if cancel_first else 404, 200)
    assert not _exists(jenv, class_id)
    assert _jobs_left(jenv, mine.user_id) == []


async def test_a_studio_action_on_an_ended_list_and_a_class_delete_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    ended = new_job(jenv.admin, owner, class_id, state="cancelled", finished_at="2026-01-01")
    ctx, ledger = make_context(owner), UnmeteredLedger()
    new = NewJob("test_kind", "{}", class_id, None, {}, "k" * 24, digest("next"))
    hold = _CancelWaiting(ctx, ended, ledger)
    gate = parked(monkeypatch, _CancelWaiting, "before")
    act = lambda: service.create_held(jenv.factory, ctx, new, limit=5, ledger=ledger, hold=hold)  # noqa: E731
    made, deleted = await _race(jenv, gate, act, _delete(jenv, owner, class_id))
    assert (made.created, deleted.reason) == (True, "class_busy")  # its new job is open
    assert _exists(jenv, class_id)
    assert sorted(_jobs_left(jenv, owner)) == ["cancelled", "queued"]


def _render(env: JobsEnv, owner: UUID, class_id: UUID) -> UUID:
    """A running render: queued with no class of its own, then claimed."""
    return env.sql(
        "INSERT INTO jobs (id, owner_id, kind, state, class_id, preview_class_id, input, "
        "idempotency_key, request_hash, credit_state, attempt, lease_version, leased_by, "
        "lease_expires_at, heartbeat_at, started_at) VALUES (gen_random_uuid(), :o, :k, "
        "'running', NULL, :c, '{}', 'render-key-0123456789', :h, 'none', 1, 1, 'w', "
        "now() + interval '1 hour', now(), now()) RETURNING id",
        o=owner,
        k=render_kind.KIND,
        c=class_id,
        h=digest("render"),
    ).scalar_one()


async def test_a_clip_render_and_a_class_delete_both_end(jenv: JobsEnv) -> None:
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    lease = Lease(_render(jenv, owner, class_id), 1, make_context(owner))
    gate = inside, release = asyncio.Event(), asyncio.Event()

    async def attempt() -> bool:
        async with fenced_session(jenv.factory, lease) as fs:
            inside.set()
            await release.wait()
            ids = {"owner_id": owner, "class_id": class_id}
            seen = await fs.db.execute(render_kind._CLASS, ids)  # pyright: ignore[reportPrivateUsage]
            return seen.first() is not None

    found, deleted = await _race(jenv, gate, attempt, _delete(jenv, owner, class_id))
    assert (found, deleted.reason) == (True, None)
    assert not _exists(jenv, class_id)
    assert _jobs_left(jenv, owner) == []


async def _delete_against(
    env: JobsEnv, owner: UUID, class_id: UUID, erase_row: Callable[[], Awaitable[Any]]
) -> list[Any]:
    """The account's row delete stopped at the class (a third transaction has a key share on it, as
    any insert of a row of the class has), then the class delete, then both run."""
    with env.admin.engine.connect() as other:
        other.execution_options(isolation_level="READ COMMITTED")  # the admin engine autocommits
        other.execute(text("SELECT 1 FROM classes WHERE id = :c FOR KEY SHARE"), {"c": class_id})
        tasks = [asyncio.ensure_future(erase_row())]
        try:
            await asyncio.wait_for(_until_blocked(env, tasks[0]), BOUND)
            tasks.append(asyncio.ensure_future(_delete(env, owner, class_id)()))
            await asyncio.wait_for(_until_blocked(env, tasks[1], waiting=2), BOUND)
            other.rollback()
            return await asyncio.wait_for(asyncio.gather(*tasks), BOUND)
        finally:
            other.rollback()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


@pytest.mark.parametrize("operator", [False, True], ids=["own", "operator"])
async def test_an_account_row_delete_and_a_class_delete_both_end(
    jenv: JobsEnv, operator: bool
) -> None:
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    new_job(jenv.admin, owner, class_id, state="completed", finished_at="2026-01-01")

    async def erase_row() -> bool:
        if not operator:
            return await erase.delete_row(jenv.factory, make_context(owner))
        async with system_session(jenv.factory) as db:  # no advisory lock on that path (guard 11)
            return await auth.delete_account(db, owner)

    gone, deleted = await _delete_against(jenv, owner, class_id, erase_row)
    assert (gone, deleted.reason) == (True, "not_found")
    assert not _exists(jenv, class_id)
    assert _jobs_left(jenv, owner) == []


async def test_the_end_of_the_accounts_jobs_and_a_class_delete_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    """``end_jobs`` cancels oldest first in one transaction, the delete locks newest first."""
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    for day in (1, 2):  # queued renders: no open job of the class itself, so it is not busy
        jenv.sql(
            "INSERT INTO jobs (id, owner_id, kind, state, class_id, preview_class_id, input, "
            "idempotency_key, request_hash, credit_state, created_at) VALUES (gen_random_uuid(), "
            ":o, :k, 'queued', NULL, :c, '{}', :key, :h, 'none', :at)",
            o=owner,
            k=render_kind.KIND,
            c=class_id,
            key=f"render-key-012345678{day}",
            h=digest("render"),
            at=f"2026-01-0{day}",
        )
    gate = parked(monkeypatch, user, "cancel")
    end = lambda: erase.end_jobs(jenv.factory, make_context(owner), UnmeteredLedger(), wait=0)  # noqa: E731
    ended, deleted = await _race(jenv, gate, end, _delete(jenv, owner, class_id))
    assert (ended.cancelled, deleted.reason) == (2, None)
    assert not _exists(jenv, class_id)
    assert _jobs_left(jenv, owner) == []


async def test_the_delete_locks_the_newest_job_first(jenv: JobsEnv) -> None:
    """A discard holds the first design when its cascade takes the older reading (ADR 0039)."""
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    ended = {"state": "completed", "finished_at": "2026-01-01"}
    made = [
        new_job(jenv.admin, owner, class_id, created_at=f"2026-01-0{day}", **ended)
        for day in (2, 3, 1)
    ]
    ids = {"owner_id": owner, "class_id": class_id}
    async with user_session(jenv.factory, make_context(owner)) as db:
        assert list((await db.execute(LOCK_JOBS, ids)).scalars()) == [made[1], made[0], made[2]]
