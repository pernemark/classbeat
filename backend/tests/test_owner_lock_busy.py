"""A write that waits for the user's other writes past the role's ``lock_timeout`` answers 503
``busy`` with ``Retry-After`` instead of 500, having changed nothing, and may be sent again (#1688;
``classbeat.auth.owner_lock``). Where something was already changed before the lock, it stays a 500.
Against Postgres as ``classbeat_app``; never the network or a real account."""

import asyncio
import uuid
from collections.abc import Awaitable
from typing import Any
from uuid import UUID

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from classbeat.account import erase
from classbeat.auth import owner_lock
from classbeat.connections import player_account
from classbeat.db import user_session
from ctx import make_context
from jobapi import Browser, owner_lock_held
from jobcore import JobsEnv


async def delete(browser: Browser, path: str) -> httpx.Response:
    answer = await browser.client.delete(path, headers=await browser.headers())
    browser.client.cookies.clear()
    return answer


def rows(jenv: JobsEnv, table: str, owner: UUID) -> int:
    statement = f"SELECT count(*) FROM {table} WHERE owner_id = :o"  # noqa: S608
    return jenv.sql(statement, o=owner).scalar_one()


async def test_every_write_that_waits_for_the_lock_too_long_is_busy_and_changes_nothing(
    jenv: JobsEnv, browsers: Any, database_url: str
) -> None:
    browser: Browser = await browsers("busy@example.com")
    other = uuid.uuid4()
    calls: dict[str, Awaitable[httpx.Response]] = {}
    async with owner_lock_held(database_url, browser.user_id):
        calls["create a job"] = browser.create()
        calls["approve a job"] = browser.approve(other, other, "0" * 64)
        calls["cancel a job"] = browser.post(f"/api/jobs/{other}/cancel")
        calls["delete a class"] = delete(browser, f"/api/classes/{other}")
        calls["disconnect"] = delete(browser, "/api/connections/mowl")
        calls["do it anyway"] = browser.post(f"/api/external-operations/{other}/do-it-anyway")
        calls["delete the account"] = browser.post(
            "/api/account/delete", {"confirm_email": "busy@example.com"}
        )
        answers = await asyncio.wait_for(asyncio.gather(*calls.values()), 30)  # the role's 5 s
    for name, answer in zip(calls, answers, strict=True):
        assert (answer.status_code, answer.json()) == (503, {"detail": {"reason": "busy"}}), name
        assert int(answer.headers["Retry-After"]) > 0, name
    assert rows(jenv, "jobs", browser.user_id) == 0
    assert rows(jenv, "connections", browser.user_id) == 1
    assert (await browser.create()).status_code == 201  # the same, once the lock is free


async def test_an_account_delete_that_has_ended_the_jobs_already_is_not_busy(
    jenv: JobsEnv, browsers: Any, database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    browser: Browser = await browsers("half@example.com")

    async def ended(*_: Any, **__: Any) -> None:
        return None

    monkeypatch.setattr(erase, "end_jobs", ended)
    async with owner_lock_held(database_url, browser.user_id):
        answer = await asyncio.wait_for(
            browser.post("/api/account/delete", {"confirm_email": "half@example.com"}), 30
        )
    assert answer.status_code == 500  # the page says it does not know what was done
    assert rows(jenv, "connections", browser.user_id) == 1


async def test_a_player_link_the_player_was_told_of_already_is_not_busy(
    jenv: JobsEnv, browsers: Any, database_url: str
) -> None:
    browser: Browser = await browsers("player@example.com")
    link = player_account.PlayerLink(uuid.uuid4(), 1, None)
    ctx = make_context(browser.user_id)
    async with owner_lock_held(database_url, browser.user_id):
        with pytest.raises(OperationalError) as failed:
            await player_account.remove_player_link(jenv.factory, ctx, link)
    assert not owner_lock.timed_out(failed.value)


@pytest.mark.parametrize(
    ("setting", "sqlstate", "busy"),
    [("lock_timeout", "55P03", True), ("statement_timeout", "57014", False)],
)
async def test_only_a_lock_timeout_of_the_owner_lock_is_busy(
    jenv: JobsEnv, browsers: Any, database_url: str, setting: str, sqlstate: str, busy: bool
) -> None:
    browser: Browser = await browsers("other-error@example.com")
    ctx = make_context(browser.user_id)
    async with owner_lock_held(database_url, browser.user_id):
        with pytest.raises(OperationalError) as failed:  # noqa: PT012 - the session ends
            async with user_session(jenv.factory, ctx) as db:
                await db.execute(text(f"SET LOCAL {setting} = '100ms'"))
                await owner_lock.lock_owner(db, ctx)
    assert getattr(failed.value.orig, "sqlstate", None) == sqlstate
    assert owner_lock.timed_out(failed.value) is busy
