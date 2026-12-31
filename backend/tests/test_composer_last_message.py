"""An approval covers the instructor's last word (ADR 0038 section 8, #1680): the approval of a
composer's list is refused ``message_pending`` while a chat message of the class is pending, and
nothing starts. Storing a message and approving take the same owner lock, so at the same moment
either the message came first (the approval is refused) or the approval did (the message follows
as a change of the class). A message that was submitted, failed or cannot be submitted never holds.
Against Postgres as ``classbeat_app``; never the network, a real account or a model."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from uuid import UUID

import httpx
import pytest
from sqlalchemy import text

from classbeat.design import limits
from classbeat.jobs import approval
from composertools import ComposerEnv, change_script, composer_flag, swap, swap_script
from jobapi import owner_lock_key
from jobtools import engine_for
from songtools import Rider

pytestmark = pytest.mark.usefixtures("jenv")

WORDS = "Make the warm-up a bit longer."


def messages(class_id: UUID) -> str:
    return f"/api/classes/{class_id}/pending-messages"


async def store(rider: Rider, class_id: UUID, message: UUID) -> httpx.Response:
    return await rider.browser.post(messages(class_id), {"message_id": str(message), "body": WORDS})


async def submit(rider: Rider, class_id: UUID, message: UUID) -> httpx.Response:
    return await rider.browser.post(f"{messages(class_id)}/{message}/submit", None)


async def approve_and_save(
    rider: Rider, waiting: tuple[UUID, UUID, str], save: bool = True
) -> httpx.Response:
    job_id, list_id, digest = waiting
    body = {"revision_id": str(list_id), "content_hash": digest, "save": save}
    return await rider.browser.post(f"/api/jobs/{job_id}/approve", body)


def status(cenv: ComposerEnv, message: UUID) -> str | None:
    return cenv.sql(
        "SELECT status FROM class_pending_messages WHERE message_id = :m", m=message
    ).scalar()


def seen(cenv: ComposerEnv, job_id: UUID) -> tuple[Any, ...]:
    """What an approval would change: the job, its events, and every request the fakes saw."""
    row = cenv.songenv.row(job_id)
    held = (row.state, row.approved_at, row.approval_save, row.attempt)
    return (*held, cenv.songenv.kinds(job_id), cenv.songenv.counts())


def refused(answer: httpx.Response) -> None:
    assert (answer.status_code, answer.json()) == (409, {"detail": {"reason": "message_pending"}})


async def ready(cenv: ComposerEnv) -> tuple[Rider, UUID, tuple[UUID, UUID, str]]:
    rider = await cenv.songenv.rider()
    class_id, _ = await cenv.sketched(rider)
    return rider, class_id, await cenv.waiting(rider, class_id)


async def until_waiting(cenv: ComposerEnv, n: int) -> None:
    """Until ``n`` requests wait for an advisory lock (the owner lock)."""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + 10
    while (
        cenv.sql(
            "SELECT count(*) FROM pg_stat_activity WHERE usename = 'classbeat_app' "
            "AND wait_event_type = 'Lock' AND wait_event = 'advisory'"
        ).scalar_one()
        < n
    ):
        assert loop.time() < deadline, f"fewer than {n} requests wait for the owner lock"
        await asyncio.sleep(0.02)


# --- the rule ---------------------------------------------------------------------------------


@pytest.mark.parametrize("save", [True, False])
async def test_a_pending_message_refuses_the_approval_and_nothing_starts(
    cenv: ComposerEnv, save: bool
) -> None:
    rider, class_id, waiting = await ready(cenv)
    message = uuid.uuid4()
    assert (await store(rider, class_id, message)).status_code == 201
    before = seen(cenv, waiting[0])
    assert before[0] == "waiting_for_approval"
    refused(await approve_and_save(rider, waiting, save))
    refused(await approve_and_save(rider, waiting, save))  # and again: it is no state of the job
    assert seen(cenv, waiting[0]) == before
    assert await cenv.songenv.claim() is None
    assert status(cenv, message) == "pending"
    # The way on: submitted, the message replaces the list, and the new list can be approved.
    made = await submit(rider, class_id, message)
    assert made.status_code == 201, made.text
    late = await approve_and_save(rider, waiting, save)
    assert late.json()["detail"]["reason"] == "superseded"
    cenv.songenv.script = change_script()
    row = await cenv.songenv.run(UUID(made.json()["job_id"]))
    assert row.state == "waiting_for_approval", (row.state, row.error_category)
    newer = (row.id, row.approval_revision_id, bytes(row.approval_hash).hex())
    assert status(cenv, message) == "submitted"
    assert (await approve_and_save(rider, newer, save)).status_code == 200


async def test_a_swapped_list_is_held_too(cenv: ComposerEnv) -> None:
    rider, class_id, waiting = await ready(cenv)
    made = await swap(rider, class_id, waiting[1])
    assert made.status_code == 201, made.text
    assert (await store(rider, class_id, uuid.uuid4())).status_code == 201  # while the swap runs
    cenv.songenv.script = swap_script()
    row = await cenv.songenv.run(UUID(made.json()["job_id"]))
    assert row.state == "waiting_for_approval", (row.state, row.error_category)
    newer = (row.id, row.approval_revision_id, bytes(row.approval_hash).hex())
    refused(await approve_and_save(rider, newer))


async def test_a_message_of_another_class_does_not_hold(cenv: ComposerEnv) -> None:
    rider, _, waiting = await ready(cenv)
    other, _ = await cenv.sketched(rider)
    assert (await store(rider, other, uuid.uuid4())).status_code == 201
    assert (await approve_and_save(rider, waiting)).status_code == 200


# --- never for good ---------------------------------------------------------------------------


async def test_a_message_that_failed_does_not_hold(
    cenv: ComposerEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    rider, class_id, waiting = await ready(cenv)
    message = uuid.uuid4()
    await store(rider, class_id, message)
    refused(await approve_and_save(rider, waiting))
    none = limits.ChatLimits(policy=limits.SettingRevisionPolicy(0))
    monkeypatch.setattr(limits, "_limits", none)  # the change is refused, the list is kept
    answer = await submit(rider, class_id, message)
    assert (answer.status_code, answer.json()["detail"]["reason"]) == (409, "revision_limit")
    assert status(cenv, message) == "failed"
    assert (await approve_and_save(rider, waiting)).status_code == 200


async def test_with_the_composer_off_a_message_nobody_can_submit_does_not_hold(
    cenv: ComposerEnv,
) -> None:
    rider, class_id, waiting = await ready(cenv)
    message = uuid.uuid4()
    await store(rider, class_id, message)
    refused(await approve_and_save(rider, waiting))
    composer_flag(cenv.songenv, None)
    off = await submit(rider, class_id, message)
    assert off.json()["detail"]["reason"] == "feature_off"
    assert (await approve_and_save(rider, waiting)).status_code == 200
    assert status(cenv, message) == "pending"  # kept: it follows once the composer is on again


async def test_a_list_that_is_not_a_composers_is_not_held(cenv: ComposerEnv) -> None:
    """There the message waits for the version this approval leads to (the design is made after
    it), and no page submits it before: holding the approval would block it for good."""
    rider = await cenv.songenv.rider()
    waiting = await cenv.songenv.waiting(rider)
    class_id = cenv.songenv.row(waiting[0]).class_id
    message = uuid.uuid4()
    assert (await store(rider, class_id, message)).status_code == 201
    assert (await rider.approve(*waiting)).status_code == 200
    assert status(cenv, message) == "pending"


# --- at the same moment -----------------------------------------------------------------------


async def follows(cenv: ComposerEnv, rider: Rider, class_id: UUID, job_id: UUID, m: UUID) -> None:
    """The approval came first: phase 2 runs with the message still pending, which then becomes
    a change of the class it made."""
    busy = await submit(rider, class_id, m)
    assert (busy.status_code, busy.json()["detail"]["reason"]) == (409, "class_busy")
    row = await cenv.songenv.run(job_id)
    assert (row.state, row.error_category) == ("completed", None)
    made = await submit(rider, class_id, m)
    assert made.status_code == 201, made.text
    job = cenv.songenv.row(UUID(made.json()["job_id"]))
    assert (job.kind, job.input["request"]) == ("revise_draft", WORDS)
    assert job.input["base_revision_id"] == str(cenv.current(class_id))


@asynccontextmanager
async def owner_lock_held(database_url: str, owner: UUID) -> AsyncIterator[Any]:
    with engine_for(database_url) as engine, engine.connect() as holder:
        holder.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"),
            {"k": owner_lock_key(owner)},
        )
        yield holder


@pytest.mark.parametrize("first", ["message", "approval"])
async def test_both_wait_for_one_lock_and_the_first_one_wins(
    cenv: ComposerEnv, database_url: str, first: str
) -> None:
    rider, class_id, waiting = await ready(cenv)
    message = uuid.uuid4()
    calls = {
        "message": lambda: store(rider, class_id, message),
        "approval": lambda: approve_and_save(rider, waiting, save=False),
    }
    second = "approval" if first == "message" else "message"
    async with owner_lock_held(database_url, rider.user_id) as holder:
        tasks: dict[str, asyncio.Task[httpx.Response]] = {}
        for n, name in enumerate((first, second), start=1):
            tasks[name] = asyncio.create_task(calls[name]())
            await until_waiting(cenv, n)  # Postgres grants the lock in the order of asking
        holder.commit()
        stored, approved = await asyncio.gather(tasks["message"], tasks["approval"])
    assert stored.status_code == 201, stored.text
    if first == "message":
        refused(approved)
        assert cenv.songenv.row(waiting[0]).state == "waiting_for_approval"
        assert await cenv.songenv.claim() is None
        return
    assert approved.status_code == 200, approved.text
    await follows(cenv, rider, class_id, waiting[0], message)


async def test_a_message_takes_the_owner_lock_before_the_class_row(
    cenv: ComposerEnv, database_url: str
) -> None:
    """The order of every transaction of the user's (#1732): the other way round, a store that
    waits for the owner lock holds the class row that the lock's holder may need: a deadlock."""
    rider, class_id, _ = await ready(cenv)
    async with owner_lock_held(database_url, rider.user_id) as holder:
        storing = asyncio.create_task(store(rider, class_id, uuid.uuid4()))
        await until_waiting(cenv, 1)
        row = text("SELECT 1 FROM classes WHERE id = :c FOR UPDATE NOWAIT")
        holder.execute(row, {"c": class_id})  # raises if the waiting store holds the row
        holder.commit()
        assert (await storing).status_code == 201


async def test_a_message_that_waits_past_the_lock_timeout_is_busy_and_may_be_sent_again(
    cenv: ComposerEnv, database_url: str
) -> None:
    rider, class_id, _ = await ready(cenv)
    message = uuid.uuid4()
    async with owner_lock_held(database_url, rider.user_id):
        busy = await asyncio.wait_for(store(rider, class_id, message), 20)  # the role's 5 s
        assert (busy.status_code, busy.json()) == (503, {"detail": {"reason": "busy"}})
        assert int(busy.headers["Retry-After"]) > 0
        assert status(cenv, message) is None
    assert (await store(rider, class_id, message)).status_code == 201


@pytest.mark.parametrize("waiting", [False, True], ids=["on a sketch", "with a list waiting"])
async def test_a_submit_that_waits_past_the_lock_timeout_is_busy_and_changes_nothing(
    cenv: ComposerEnv, database_url: str, waiting: bool
) -> None:
    rider = await cenv.songenv.rider()
    class_id, _ = await cenv.sketched(rider)
    if waiting:  # the message becomes a change that replaces the waiting job
        await cenv.waiting(rider, class_id)
    message = uuid.uuid4()
    assert (await store(rider, class_id, message)).status_code == 201
    jobs = "SELECT id, state FROM jobs WHERE class_id = :c ORDER BY id"
    before = cenv.sql(jobs, c=class_id).all()
    async with owner_lock_held(database_url, rider.user_id):
        busy = await asyncio.wait_for(submit(rider, class_id, message), 20)  # the role's 5 s
        assert (busy.status_code, busy.json()) == (503, {"detail": {"reason": "busy"}})
        assert int(busy.headers["Retry-After"]) > 0
        assert status(cenv, message) == "pending"
        assert cenv.sql(jobs, c=class_id).all() == before
    assert (await submit(rider, class_id, message)).status_code == 201


async def test_a_message_sent_inside_an_open_approval_waits_for_its_commit(
    cenv: ComposerEnv, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The race: the approval has read "no message" and has not committed. Without the shared
    lock the message would be stored now, before the approval that never saw it."""
    rider, class_id, waiting = await ready(cenv)
    message = uuid.uuid4()
    checked, go = asyncio.Event(), asyncio.Event()
    reset = approval.reset_spotdown_budget  # runs after every check, before the commit

    async def paused(*args: Any) -> None:
        checked.set()
        await go.wait()
        await reset(*args)

    monkeypatch.setattr(approval, "reset_spotdown_budget", paused)
    approving = asyncio.create_task(approve_and_save(rider, waiting, save=False))
    try:
        await asyncio.wait_for(checked.wait(), 10)
        storing = asyncio.create_task(store(rider, class_id, message))
        done, _ = await asyncio.wait({storing}, timeout=1.0)
        assert not done, "the message was stored inside an approval that did not see it"
        assert status(cenv, message) is None
    finally:
        go.set()
    approved, stored = await asyncio.gather(approving, storing)
    assert (approved.status_code, stored.status_code) == (200, 201), stored.text
    await follows(cenv, rider, class_id, waiting[0], message)
