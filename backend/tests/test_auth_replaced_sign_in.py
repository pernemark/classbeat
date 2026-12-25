"""Signing out with a session token that a *sign-in* replaced a moment ago (#1695, ADR 0003
amendment of 2026-12-25): the session that sign-in made ends too, whoever it belongs to.

``test_auth_replaced_tokens`` has the rotations. The difference: a session a sign-in made is ended
by a sign-out only, never by another sign-in, so a sign-in sent twice cannot end its own session.
"""

import asyncio
from typing import Any
from uuid import UUID

import httpx
import pytest
from sqlalchemy import text

from authtools import Env, set_cookies
from browsertabs import EMAIL, OTHER, Tabs, signed_in
from classbeat import auth
from classbeat.auth import routes
from classbeat.auth.userlock import lock_user
from flows import PASSWORD, Browser, reason, user_with_password
from oauthtools import fake as fake
from oauthtools import make_invite, sign_up_with
from oauthtools import oenv as oenv
from oidcfake import FakeProviders
from passkeysignin import SIGNIN_FINISH, SIGNIN_START, with_passkey
from passkeytools import penv as penv
from test_auth_replaced_tokens import (
    LOGOUT,
    LOGOUT_ALL,
    another_device,
    before,
    rotation,
    session_of,
    sessions,
)
from test_auth_reset_races import until_it_waits

LOGIN = "/api/auth/login"
SIGN_OUTS = ["logout", "logout-all", "list"]
PROVIDER_USER = "g@example.com"  # who the fake provider signs in


async def a_sign_in(tabs: Tabs, email: str = EMAIL) -> httpx.Response:
    """The answer to a password sign-in; it has not arrived in the browser yet."""
    late = await tabs.answer_to_post(LOGIN, {"email": email, "password": PASSWORD})
    assert late.status_code == 200, late.text
    return late


async def signed_out(env: Env) -> list[tuple[str, str, str]]:
    """The sign-out events: whose, which kind, which session."""
    async with env.db() as db:
        rows = await db.execute(
            text(
                "SELECT u.email, e.kind, e.detail->>'session_id' AS id FROM auth_events e "
                "JOIN users u ON u.id = e.user_id WHERE e.kind LIKE 'sign_out%' ORDER BY e.at"
            )
        )
        return [(row.email, row.kind, row.id) for row in rows]


async def kinds(env: Env) -> list[str]:
    async with env.db() as db:
        rows = await db.execute(text("SELECT kind FROM replaced_tokens ORDER BY kind"))
        return list(rows.scalars())


def copy_of(tabs: Tabs) -> Tabs:
    """The browser as it is now: what a request sent at this moment carries."""
    early = Tabs(tabs.env)
    early.jar = httpx.Cookies(tabs.jar)
    return early


async def ends_for_good(tabs: Tabs, late: httpx.Response, email: str) -> None:
    """A sign-out sent with the old cookie ends the session of ``late``, and only that one."""
    env = tabs.env
    made, others = await session_of(env, late), await sessions(env) - 1

    out = tabs.arrives(await tabs.answer_to_post(LOGOUT))

    assert out.status_code == 204
    assert tabs.session is None
    tabs.arrives(late)
    assert tabs.session is not None  # the late cookie is in the browser, and worth nothing
    assert await tabs.who() is None
    assert await signed_out(env) == [(email, "sign_out", str(made))]  # in its own user's list
    assert await sessions(env) == others


# --- the sign-in has committed, its answer is on the way ----------------------------------------


@pytest.mark.parametrize("email", [EMAIL, OTHER])
async def test_a_sign_out_during_a_sign_in_signs_the_browser_out_for_good(
    env: Env, email: str
) -> None:
    tabs = await signed_in(env)
    elsewhere = await another_device(env), await another_device(env, OTHER)
    await ends_for_good(tabs, await a_sign_in(tabs, email), email)
    assert [await device.who() for device in elsewhere] == [EMAIL, OTHER]


@pytest.mark.parametrize("email", [EMAIL, OTHER])
async def test_a_sign_out_during_a_passkey_sign_in(penv: Env, email: str) -> None:
    holder = await with_passkey(penv, email)
    if email == OTHER:
        await user_with_password(penv, EMAIL)
    await penv.run("DELETE FROM auth_events")
    tabs = Tabs(penv)
    await tabs.sign_in()
    options = (await tabs.post(SIGNIN_START)).json()
    credential = holder.device.get(options, holder.handle)
    late = await tabs.answer_to_post(SIGNIN_FINISH, {"credential": credential})
    assert late.status_code == 200, late.text
    await ends_for_good(tabs, late, email)


@pytest.mark.parametrize("account", ["the same", "another", "a new one"])
async def test_a_sign_out_during_a_provider_sign_in(
    oenv: Env, fake: FakeProviders, account: str
) -> None:
    """Through a provider, also when that creates the account (a sign-up)."""
    same, first_time = account == "the same", account == "a new one"
    invite = await make_invite(oenv)
    if not first_time:
        await sign_up_with(Browser(oenv), fake, "google", invite=invite)
    await user_with_password(oenv, EMAIL)
    tabs = Tabs(oenv)
    if same:
        hashed = await oenv.app.state.password_hasher.hash(PASSWORD)
        await oenv.run(
            "UPDATE users SET password_hash = :h WHERE email = :e", h=hashed, e=PROVIDER_USER
        )
    await tabs.sign_in(PROVIDER_USER if same else EMAIL)
    body = {"purpose": "sign_up", "invite_code": invite} if first_time else {"purpose": "sign_in"}
    started = await tabs.post("/api/auth/oauth/google/start", body)
    assert started.status_code == 200, started.text
    late = await tabs.answer("GET", fake.complete(started.json()["authorization_url"]))
    assert late.status_code == 303
    await ends_for_good(tabs, late, PROVIDER_USER)


@pytest.mark.parametrize("email", [EMAIL, OTHER])
async def test_sign_out_everywhere_during_a_sign_in_ends_only_this_browsers_session(
    env: Env, email: str
) -> None:
    tabs = await signed_in(env)
    elsewhere = await another_device(env, email)
    late = await a_sign_in(tabs, email)
    out = await tabs.answer_to_post(LOGOUT_ALL)
    assert (out.status_code, reason(out)) == (401, "not_authenticated")
    assert set_cookies(out) == []
    tabs.arrives(late)
    assert await tabs.who() is None
    assert await elsewhere.who() == email
    assert [kind for _, kind, _ in await signed_out(env)] == ["sign_out"]


# --- the sign-out read a valid session, the sign-in committed before it had the lock -------------


@pytest.mark.parametrize("email", [EMAIL, OTHER])
@pytest.mark.parametrize("how", SIGN_OUTS)
async def test_a_sign_in_that_wins_the_lock_does_not_survive_the_sign_out(
    env: Env, monkeypatch: pytest.MonkeyPatch, how: str, email: str
) -> None:
    tabs = await signed_in(env)
    state = await tabs.state()
    elsewhere = await another_device(env, OTHER)  # never the account that asks
    late: list[httpx.Response] = []

    async def signs_in() -> None:
        late.append(await a_sign_in(tabs, email))

    before(monkeypatch, routes, "lock_user", signs_in)
    method, path = {
        "logout": ("POST", LOGOUT),
        "logout-all": ("POST", LOGOUT_ALL),
        "list": ("DELETE", f"/api/auth/sessions/{state['session']['id']}"),
    }[how]
    out = tabs.arrives(await tabs.answer(method, path, None, state["csrf_token"]))
    assert out.status_code == 204
    assert tabs.session is None

    tabs.arrives(late[0])

    assert await tabs.who() is None
    assert await sessions(env) == 1
    assert await elsewhere.who() == OTHER
    assert [whose for whose, _, _ in await signed_out(env)] == [email]


async def test_a_sign_out_that_waits_for_the_sign_in_ends_its_session(env: Env) -> None:
    """The sign-in as another user is not committed yet: the two hold different user row locks and
    meet at the old session's row."""
    tabs = await signed_in(env)
    old = tabs.jar[auth.SESSION_COOKIE]
    csrf = (await tabs.state())["csrf_token"]
    other = await env.scalar("SELECT id FROM users WHERE email = :e", e=OTHER)
    assert isinstance(other, UUID)
    task = None
    try:
        async with env.db() as db:
            await lock_user(db, other)
            await auth.start_session(
                db, env.settings, other, user_agent=None, ip=None, replacing_token=old, mark=None
            )
            task = asyncio.ensure_future(tabs.answer("POST", LOGOUT, None, csrf))
            await until_it_waits(env, task)
    finally:
        if task is not None and not task.done():
            await asyncio.wait([task])
    assert task is not None
    assert (await task).status_code == 204
    assert await sessions(env) == 0
    assert [whose for whose, _, _ in await signed_out(env)] == [OTHER]


# --- a sign-in does not end what a sign-in made ---------------------------------------------------


@pytest.mark.parametrize("second", [EMAIL, OTHER])
async def test_a_sign_in_sent_twice_keeps_both_sessions_and_one_sign_out_ends_them(
    env: Env, second: str
) -> None:
    tabs = await signed_in(env)
    late = [await a_sign_in(tabs), await a_sign_in(tabs, second)]
    for answer, who in ((late[1], second), (late[0], EMAIL)):  # out of order: both cookies work
        browser = copy_of(tabs)
        browser.arrives(answer)
        assert await browser.who() == who

    assert (await tabs.answer_to_post(LOGOUT)).status_code == 204

    assert await sessions(env) == 0
    assert sorted(whose for whose, _, _ in await signed_out(env)) == sorted([EMAIL, second])


async def test_a_rotation_does_not_open_a_sign_ins_session_to_other_sign_ins(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sign-in, then re-authentication: the first token still says "a sign-in replaced me"."""
    tabs = await signed_in(env)
    early = copy_of(tabs)
    tabs.arrives(await a_sign_in(tabs))
    tabs.arrives(await rotation(tabs, monkeypatch))
    assert await kinds(env) == ["rotation", "sign_in"]

    await a_sign_in(copy_of(early), OTHER)
    assert await tabs.who() == EMAIL

    assert (await early.answer_to_post(LOGOUT)).status_code == 204
    assert await sessions(env) == 0


@pytest.mark.parametrize("email", [EMAIL, OTHER])
@pytest.mark.parametrize("arrived", [True, False])
async def test_the_first_token_of_a_rotation_and_a_sign_in_ends_the_newest_session(
    env: Env, monkeypatch: pytest.MonkeyPatch, email: str, arrived: bool
) -> None:
    """The sign-in took over the tokens of the session it replaced, whether the browser had the
    rotated cookie by then or not."""
    tabs = await signed_in(env)
    early = copy_of(tabs)
    rotated = await rotation(tabs, monkeypatch)
    if arrived:
        tabs.arrives(rotated)
    late = await a_sign_in(tabs, email)
    assert await kinds(env) == ["sign_in"] * (2 if arrived else 1)  # one row per token

    assert (await early.answer_to_post(LOGOUT)).status_code == 204

    tabs.arrives(late)
    assert await tabs.who() is None
    assert await sessions(env) == 0


async def test_a_sign_in_as_another_user_waits_for_the_second_rotation_of_a_chain(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The first token of a chain, the second rotation not committed: the sign-in finds the middle
    session gone once it is, and must look again to end the newest one."""
    tabs = await signed_in(env)
    early = copy_of(tabs)
    tabs.arrives(await rotation(tabs, monkeypatch))
    middle = tabs.jar[auth.SESSION_COOKIE]
    resolved = await auth.resolve_session(env.factory, env.settings, middle)
    assert resolved.info is not None
    csrf = (await early.state())["csrf_token"]
    task = None
    try:
        async with env.db() as db:
            await lock_user(db, resolved.info.user_id)
            await auth.rotate_session(db, resolved.info, reauth=True, mark=None)
            body = {"email": OTHER, "password": PASSWORD}
            task = asyncio.ensure_future(early.answer("POST", LOGIN, body, csrf))
            await until_it_waits(env, task)
    finally:
        if task is not None and not task.done():
            await asyncio.wait([task])
    assert task is not None
    assert (await task).status_code == 200
    left = await env.row(
        "SELECT u.email, count(*) OVER () AS n FROM sessions s JOIN users u ON u.id = s.user_id"
    )
    assert (left.email, left.n) == (OTHER, 1)
    assert await kinds(env) == ["sign_in", "sign_in"]  # it took over both tokens of the chain


# --- the lock of a sign-out with a replaced token -------------------------------------------------


@pytest.mark.parametrize("email", [EMAIL, OTHER])
async def test_a_sign_out_takes_the_user_row_before_the_session(env: Env, email: str) -> None:
    """An account deletion holds the user row and then deletes the sessions. A sign-out that had
    the session first would wait for the user row with its event, and the two would deadlock."""
    tabs = await signed_in(env)
    await a_sign_in(tabs, email)
    csrf = (await tabs.state())["csrf_token"]
    task = None
    try:
        async with env.db() as db:
            await db.execute(text("SELECT 1 FROM users WHERE email = :e FOR UPDATE"), {"e": email})
            task = asyncio.ensure_future(tabs.answer("POST", LOGOUT, None, csrf))
            await until_it_waits(env, task)
            free = await db.execute(text("SELECT id FROM sessions FOR UPDATE NOWAIT"))
            assert len(free.all()) == 1
            await db.execute(text("DELETE FROM users WHERE email = :e"), {"e": email})
    finally:
        if task is not None and not task.done():
            await asyncio.wait([task])
    assert task is not None
    answer = await task
    assert answer.status_code == 204
    assert set_cookies(answer) == []  # the deletion ended it, not the sign-out
    assert await sessions(env) == 0


# --- what is not written down, and cleaning up ----------------------------------------------------


@pytest.mark.parametrize("path", [LOGOUT, LOGOUT_ALL])
async def test_after_its_time_a_token_a_sign_in_replaced_does_nothing(env: Env, path: str) -> None:
    tabs = await signed_in(env)
    late = await a_sign_in(tabs, OTHER)
    await env.run("UPDATE replaced_tokens SET expires_at = now()")
    answer = await tabs.answer_to_post(path)
    assert set_cookies(answer) == []
    assert await signed_out(env) == []
    tabs.arrives(late)
    assert await tabs.who() == OTHER


@pytest.mark.parametrize("ended", ["DELETE FROM sessions", "DELETE FROM users WHERE email = :e"])
async def test_a_token_that_was_revoked_before_the_sign_in_gains_nothing(
    env: Env, ended: str
) -> None:
    """Only a session that lived until the sign-in, or one replaced a moment ago, is written down:
    a stolen token whose session the user ended stays worth nothing."""
    tabs = await signed_in(env)
    await env.run(ended, **({"e": EMAIL} if ":e" in ended else {}))
    late = await a_sign_in(tabs, OTHER)
    assert await kinds(env) == []
    assert (await tabs.answer_to_post(LOGOUT)).status_code == 204
    tabs.arrives(late)
    assert await tabs.who() == OTHER


async def test_a_first_sign_in_writes_nothing_down(env: Env) -> None:
    await signed_in(env)
    assert await kinds(env) == []


@pytest.mark.parametrize(("deleted", "left"), [(EMAIL, 1), (OTHER, 0)])
async def test_a_row_between_two_accounts_names_neither_and_goes_with_its_session(
    env: Env, deleted: str, left: int
) -> None:
    """A's token led to B's session. The row goes with B's session; when A's account goes it stays
    until its time is up, as the hash of a random token that opens nothing."""
    tabs = await signed_in(env)
    await a_sign_in(tabs, OTHER)
    row: Any = await env.row("SELECT * FROM replaced_tokens")
    assert set(row._mapping) == {"token_hash", "session_id", "kind", "expires_at"}
    await env.run("DELETE FROM users WHERE email = :e", e=deleted)
    assert len(await kinds(env)) == left
    await env.run("UPDATE replaced_tokens SET expires_at = now()")
    await auth.purge_expired(env.factory, env.settings)
    assert await kinds(env) == []
