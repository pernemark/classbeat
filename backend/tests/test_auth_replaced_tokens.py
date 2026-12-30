"""Signing out or in with a session token a rotation just replaced (#1695, ADR 0003 amendment of
2026-12-25): the replacement ends too, so its cookie is dead when the late answer brings it.
A token a sign-in replaced: ``test_auth_replaced_sign_in``.

One browser with a real cookie jar (``browsertabs``), a rotation whose answer is held back, and a
sign-out or a sign-in sent with the old cookie meanwhile. The old token ends that one session and
does nothing else.
"""

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any
from uuid import UUID

import httpx
import pytest
from sqlalchemy import text

from authtools import Env, set_cookies
from browsertabs import EMAIL, OTHER, Tabs, reauthentication, signed_in
from classbeat import auth
from classbeat.auth import routes, totp
from classbeat.auth.replaced_tokens import REPLACED_FOR
from classbeat.auth.userlock import lock_user
from flows import PASSWORD, reason
from mfatools import step_of
from passkeytools import penv as penv
from test_auth_reset_races import until_it_waits

LOGOUT, LOGOUT_ALL = "/api/auth/logout", "/api/auth/logout-all"
ROTATIONS = ["password", "passkey", "totp"]


async def nothing() -> None:
    return None


async def rotation(
    tabs: Tabs, monkeypatch: pytest.MonkeyPatch, method: str = "password"
) -> httpx.Response:
    """The answer to a rotation that has committed; it has not arrived in the browser yet."""
    if method == "totp":
        started = (await tabs.post("/api/auth/mfa/totp/start")).json()
        code = totp.code_for_step(started["secret"], step_of(totp.clock()))
        late = await tabs.answer_to_post(
            "/api/auth/mfa/totp/confirm", {"pending": started["pending"], "code": code}
        )
    else:
        late = await reauthentication(tabs, monkeypatch, method, nothing)
    assert late.status_code == 200, late.text
    return late


def token_in(response: httpx.Response) -> str:
    """The session token an answer brings; never compared in an assert, which would print it."""
    jar = httpx.Cookies()
    jar.extract_cookies(response)
    return jar[auth.SESSION_COOKIE]


async def session_of(env: Env, response: httpx.Response) -> UUID:
    """The id of the session an answer brings."""
    digest = auth.token_hash(token_in(response))
    found = await env.scalar("SELECT id FROM sessions WHERE token_hash = :h", h=digest)
    assert isinstance(found, UUID)
    return found


async def another_device(env: Env, email: str = EMAIL) -> Tabs:
    device = Tabs(env)
    await device.sign_in(email)
    return device


async def sessions(env: Env) -> int:
    return await env.scalar("SELECT count(*) FROM sessions")  # type: ignore[return-value]


async def sign_outs(env: Env) -> list[tuple[str, Any]]:
    async with env.db() as db:
        rows = await db.execute(
            text("SELECT kind, detail FROM auth_events WHERE kind LIKE 'sign_out%' ORDER BY at")
        )
        return [(row.kind, row.detail) for row in rows]


def before(
    monkeypatch: pytest.MonkeyPatch, module: object, name: str, first: Callable[[], Awaitable[Any]]
) -> None:
    """``module.name`` runs ``first`` before its first call."""
    original, pending = getattr(module, name), [first]

    async def wrapper(*args: Any, **kwargs: Any) -> Any:
        if pending:
            await pending.pop()()
        return await original(*args, **kwargs)

    monkeypatch.setattr(module, name, wrapper)


# --- signing out while the rotation's answer is on the way (AC1) --------------------------------


@pytest.mark.parametrize("method", ROTATIONS)
async def test_a_sign_out_during_a_rotation_signs_the_browser_out_for_good(
    penv: Env, monkeypatch: pytest.MonkeyPatch, method: str
) -> None:
    tabs = await signed_in(penv)
    elsewhere = await another_device(penv)
    late = await rotation(tabs, monkeypatch, method)
    replacement = await session_of(penv, late)

    out = tabs.arrives(await tabs.answer_to_post(LOGOUT))

    assert out.status_code == 204
    assert tabs.session is None
    tabs.arrives(late)
    assert tabs.session is not None  # the late cookie is in the browser, and worth nothing
    assert await tabs.who() is None
    assert await sign_outs(penv) == [("sign_out", {"session_id": str(replacement)})]
    assert await elsewhere.who() == EMAIL  # only that one session ended
    assert await sessions(penv) == 1


async def test_sign_out_everywhere_during_a_rotation_ends_only_this_browsers_session(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The old token no longer says who is asking, so it cannot end the other devices (AC2): the
    answer stays 401, as for every request that is not signed in."""
    tabs = await signed_in(env)
    elsewhere = await another_device(env)
    late = await rotation(tabs, monkeypatch)

    out = await tabs.answer_to_post(LOGOUT_ALL)

    assert (out.status_code, reason(out)) == (401, "not_authenticated")
    assert set_cookies(out) == []
    tabs.arrives(out)
    tabs.arrives(late)
    assert await tabs.who() is None
    assert [kind for kind, _ in await sign_outs(env)] == ["sign_out"]  # not "everywhere"
    assert await elsewhere.who() == EMAIL


@pytest.mark.parametrize("path", [LOGOUT, LOGOUT_ALL])
async def test_a_rotation_that_wins_the_lock_does_not_survive_the_sign_out(
    env: Env, monkeypatch: pytest.MonkeyPatch, path: str
) -> None:
    """The sign-out read a valid session; the rotation commits before it has the user row lock."""
    tabs = await signed_in(env)
    late: list[httpx.Response] = []

    async def rotates() -> None:
        late.append(await tabs.answer_to_post("/api/auth/reauth", {"password": PASSWORD}))

    before(monkeypatch, routes, "lock_user", rotates)
    out = tabs.arrives(await tabs.answer_to_post(path))
    assert (out.status_code, late[0].status_code) == (204, 200)

    tabs.arrives(late[0])

    assert await tabs.who() is None
    assert await sessions(env) == 0
    assert len(await sign_outs(env)) == 1


async def test_ending_this_session_from_the_list_ends_a_rotation_that_won_the_lock(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    tabs = await signed_in(env)
    state = await tabs.state()
    late: list[httpx.Response] = []

    async def rotates() -> None:
        late.append(await tabs.answer_to_post("/api/auth/reauth", {"password": PASSWORD}))

    before(monkeypatch, routes, "lock_user", rotates)
    path = f"/api/auth/sessions/{state['session']['id']}"
    ended = tabs.arrives(await tabs.answer("DELETE", path, None, state["csrf_token"]))
    assert ended.status_code == 204
    assert tabs.session is None

    tabs.arrives(late[0])

    assert await tabs.who() is None
    assert await sessions(env) == 0


# --- signing in while the rotation's answer is on the way (AC1) ----------------------------------


@pytest.mark.parametrize("email", [OTHER, EMAIL])
@pytest.mark.parametrize("method", ROTATIONS)
async def test_a_sign_in_during_a_rotation_ends_the_earlier_session(
    penv: Env, monkeypatch: pytest.MonkeyPatch, method: str, email: str
) -> None:
    """The late cookie takes the newer one's place in the browser, but the browser is then signed
    out, never signed in again as the account it left."""
    tabs = await signed_in(penv)
    elsewhere = await another_device(penv)
    late = await rotation(tabs, monkeypatch, method)
    await tabs.sign_in(email)
    newer = tabs.session
    assert await tabs.who() == email

    tabs.arrives(late)

    assert tabs.session != newer
    assert await tabs.who() is None
    assert await sessions(penv) == 2  # the new sign-in and the other device
    assert await elsewhere.who() == EMAIL


async def test_a_sign_in_with_a_replaced_token_inherits_nothing(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The old token ends the session; it does not stand for it (its MFA, step-up or expiry)."""
    tabs = await signed_in(env)
    await rotation(tabs, monkeypatch)
    await env.run(
        "UPDATE sessions SET mfa_at = now(), stepup_at = now(), "
        "expires_at = now() + interval '1 hour'"
    )
    await tabs.sign_in()
    row = await env.row(
        "SELECT mfa_at, stepup_at, expires_at > now() + interval '29 days' AS whole, "
        "count(*) OVER () AS n FROM sessions"
    )
    assert (row.mfa_at, row.stepup_at, row.whole, row.n) == (None, None, True, 1)


async def test_a_failed_sign_in_ends_nothing(env: Env, monkeypatch: pytest.MonkeyPatch) -> None:
    tabs = await signed_in(env)
    late = await rotation(tabs, monkeypatch)
    refused = await tabs.post("/api/auth/login", {"email": OTHER, "password": "not the password"})
    assert refused.status_code == 401
    tabs.arrives(late)
    assert await tabs.who() == EMAIL


async def test_a_sign_in_that_waits_for_the_rotation_ends_its_session(env: Env) -> None:
    """Another account signs in while the rotation is not committed yet. The two hold different
    user row locks and meet at the old session's row."""
    tabs = await signed_in(env)
    old = tabs.jar[auth.SESSION_COOKIE]
    resolved = await auth.resolve_session(env.factory, env.settings, old)
    assert resolved.info is not None
    csrf = (await tabs.state())["csrf_token"]
    task = None
    try:
        async with env.db() as db:
            await lock_user(db, resolved.info.user_id)
            await auth.rotate_session(db, resolved.info, reauth=True, mark=None)
            body = {"email": OTHER, "password": PASSWORD}
            task = asyncio.ensure_future(tabs.answer("POST", "/api/auth/login", body, csrf))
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


# --- several rotations in a row -----------------------------------------------------------------


async def test_the_first_token_of_a_chain_ends_the_newest_session(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A sign-out sent before the first rotation's answer came, handled after the second one."""
    tabs = await signed_in(env)
    early = Tabs(env)
    early.jar = httpx.Cookies(tabs.jar)
    tabs.arrives(await rotation(tabs, monkeypatch))
    late = await rotation(tabs, monkeypatch)
    assert await env.scalar("SELECT count(*) FROM replaced_tokens") == 2

    assert (await early.answer_to_post(LOGOUT)).status_code == 204

    tabs.arrives(late)
    assert await tabs.who() is None
    assert await sessions(env) == 0
    assert await env.scalar("SELECT count(*) FROM replaced_tokens") == 0  # they go with it


async def test_each_token_keeps_its_own_time_in_a_chain(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    tabs = await signed_in(env)
    tabs.arrives(await rotation(tabs, monkeypatch))
    await env.run("UPDATE replaced_tokens SET expires_at = expires_at - interval '5 minutes'")
    tabs.arrives(await rotation(tabs, monkeypatch))
    async with env.db() as db:
        rows = await db.execute(
            text("SELECT now() - expires_at AS age FROM replaced_tokens ORDER BY expires_at")
        )
        left = [-row.age.total_seconds() for row in rows]
    whole = REPLACED_FOR.total_seconds()
    assert left == [pytest.approx(whole - 300, abs=30), pytest.approx(whole, abs=30)]

    await env.run("UPDATE replaced_tokens SET expires_at = now()")
    tabs.arrives(await rotation(tabs, monkeypatch))
    assert await env.scalar("SELECT count(*) FROM replaced_tokens") == 1  # the rest is dropped


# --- what the old token cannot do (AC2) ----------------------------------------------------------


@pytest.mark.parametrize("path", [LOGOUT, LOGOUT_ALL, "/api/auth/login"])
async def test_after_its_time_a_replaced_token_does_nothing(
    env: Env, monkeypatch: pytest.MonkeyPatch, path: str
) -> None:
    tabs = await signed_in(env)
    late = await rotation(tabs, monkeypatch)
    await env.run("UPDATE replaced_tokens SET expires_at = now()")
    body = {"email": OTHER, "password": PASSWORD} if path.endswith("login") else None
    answer = await tabs.answer_to_post(path, body)
    if path == LOGOUT:
        assert answer.status_code == 204
        assert set_cookies(answer) == []  # nothing ended, so the cookie is left alone (#1685)
    assert await sign_outs(env) == []
    tabs.arrives(late)
    assert await tabs.who() == EMAIL


async def test_a_replaced_token_is_not_a_sign_in(env: Env, monkeypatch: pytest.MonkeyPatch) -> None:
    """Every kind of use but the sign-out answers as without a session and ends nothing."""
    tabs = await signed_in(env)
    late = await rotation(tabs, monkeypatch)
    old = tabs.jar[auth.SESSION_COOKIE]
    assert (await auth.resolve_session(env.factory, env.settings, old)).outcome == "anonymous"
    assert await tabs.who() is None
    for path in ("/api/auth/sessions", "/api/auth/events", "/api/auth/mfa"):
        assert (await tabs.get(path)).status_code == 401
    for path, body in (
        ("/api/auth/reauth", {"password": PASSWORD}),
        ("/api/auth/mfa/totp/start", None),
        ("/api/auth/password/change", {"new_password": "another long password"}),
    ):
        assert (await tabs.answer_to_post(path, body)).status_code == 401
    tabs.arrives(late)
    assert await tabs.who() == EMAIL


async def test_a_sign_out_needs_the_browsers_own_csrf_token(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The old session's token is refused; the page then asks for the one that applies."""
    tabs = await signed_in(env)
    csrf = (await tabs.state())["csrf_token"]
    late = await rotation(tabs, monkeypatch)
    refused = await tabs.answer("POST", LOGOUT, None, csrf)
    assert (refused.status_code, reason(refused)) == (403, "csrf_token_invalid")
    tabs.arrives(late)
    assert await tabs.who() == EMAIL


async def test_a_deleted_accounts_replaced_token_ends_nothing(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    tabs = await signed_in(env)
    await rotation(tabs, monkeypatch)
    await env.run("DELETE FROM users WHERE email = :e", e=EMAIL)
    assert await env.scalar("SELECT count(*) FROM replaced_tokens") == 0
    answer = await tabs.answer_to_post(LOGOUT)
    assert answer.status_code == 204
    assert await sign_outs(env) == []


async def test_only_the_hash_of_a_replaced_token_is_stored(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    tabs = await signed_in(env)
    old = auth.token_hash(tabs.jar[auth.SESSION_COOKIE])
    late = await rotation(tabs, monkeypatch)
    new = await session_of(env, late)
    row = await env.row("SELECT * FROM replaced_tokens")
    assert (bytes(row.token_hash) == old, row.session_id == new) == (True, True)
    assert set(row._mapping) == {"token_hash", "session_id", "kind", "expires_at"}
