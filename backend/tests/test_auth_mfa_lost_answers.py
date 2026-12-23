"""What the server says after a two-factor call acted and its answer was lost (#1608).

The browser then keeps its old cookie. The page words these outcomes and offers a way out, and
``frontend/src/components/account/twoFactorNoAnswer.test.tsx`` replays them: a change here changes
what that page may promise.

It also pins which calls can answer 503 ``busy`` **after** they acted: the rate-limit slots are
given back once the change is committed, and a lock timeout there is a ``busy`` like any other.
"""

from typing import Any
from uuid import UUID

import httpx
import psycopg
import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.sql.dml import Insert

from authtools import ORIGIN, Env, session_cookie, set_cookies
from classbeat.auth import limit_writes, totp
from flows import PASSWORD, user_with_password
from mfatools import Actor, step_of
from passkeytools import penv as penv
from passkeytools import register, user_id_of
from passkeytools import signed_in as passkey_browser
from webauthnfake import SoftAuthenticator

ANONYMOUS = (401, "not_authenticated")
BUSY = (503, "busy")


def said(response: httpx.Response) -> tuple[int, str | None]:
    if response.status_code < 400:
        return response.status_code, None
    return response.status_code, response.json()["detail"]["reason"]


async def lost(actor: Actor, method: str, path: str, json: Any = None) -> None:
    """The server acts, and neither the body nor the cookie arrives."""
    before = actor.token
    response = await actor.call(method, path, json)
    assert response.status_code < 300, response.text
    actor.token = before


def next_code(clock: list[float], secret: str) -> str:
    """The app's next code: a step is taken once."""
    clock[0] += totp.PERIOD
    return totp.code_for_step(secret, step_of(clock[0]))


async def started(actor: Actor) -> tuple[str, dict[str, str]]:
    body = (await actor.post("/api/auth/mfa/totp/start")).json()
    code = totp.code_for_step(body["secret"], step_of(totp.clock()))
    return body["secret"], {"pending": body["pending"], "code": code}


async def dead_session(actor: Actor, path: str, json: Any = None) -> tuple[int, str | None]:
    """A POST with the replaced cookie, as the browser sends it: with the anonymous CSRF cookie that
    the session read before it set (``Actor`` drops that one)."""
    info = await actor.client.get("/api/auth/session", headers=session_cookie(actor.token))
    jar = "; ".join(cookie.split(";")[0] for cookie in set_cookies(info))
    headers = {
        "Origin": ORIGIN,
        "X-CSRF-Token": info.json()["csrf_token"],
        "Cookie": f"{session_cookie(actor.token)['Cookie']}; {jar}",
    }
    response = await actor.client.post(path, headers=headers, json=json)
    actor.client.cookies.clear()
    return said(response)


async def signed_in(actor: Actor) -> bool:
    return (await actor.get("/api/auth/session")).json()["authenticated"]


@pytest.mark.parametrize("role", ["admin", "user"])
async def test_a_lost_turn_on(env: Env, make_actor: Any, clock: list[float], role: str) -> None:
    user_id: UUID = await env.user("a@example.com", role=role)
    actor = await make_actor(user_id)
    secret, body = await started(actor)
    await lost(actor, "POST", "/api/auth/mfa/totp/confirm", body)

    assert not await signed_in(actor)
    assert await dead_session(actor, "/api/auth/mfa/totp/confirm", body) == ANONYMOUS
    assert await dead_session(actor, "/api/auth/mfa/totp/start") == ANONYMOUS

    # The way out: sign in again, a code from the app, new recovery codes.
    again = await make_actor(user_id)
    status = (await again.get("/api/auth/mfa")).json()
    assert status == {"totp_enabled": True, "recovery_codes_left": 10}
    refused = said(await again.post("/api/auth/mfa/recovery-codes"))
    assert refused == (403, "stepup_required")
    if role == "admin":
        assert said(await again.get("/api/admin/whoami")) == (403, "mfa_required")
        path = "/api/auth/mfa/verify"  # the admin gate's code is the step-up too
    else:
        path = "/api/auth/mfa/stepup"
    assert said(await again.post(path, {"code": next_code(clock, secret)})) == (200, None)
    if role == "admin":
        assert said(await again.get("/api/admin/whoami")) == (200, None)
    codes = await again.post("/api/auth/mfa/recovery-codes")
    assert len(codes.json()["recovery_codes"]) == 10


async def test_a_lost_turn_off(env: Env, make_actor: Any, clock: list[float]) -> None:
    actor = await make_actor(await env.user("a@example.com", role="admin"))
    secret, _ = await actor.enroll()
    await lost(actor, "DELETE", "/api/auth/mfa/totp")

    # A second try asks for a step-up that no code can give.
    assert said(await actor.call("DELETE", "/api/auth/mfa/totp")) == (403, "stepup_required")
    code = {"code": next_code(clock, secret)}
    assert said(await actor.post("/api/auth/mfa/stepup", code)) == (409, "totp_not_enabled")

    # The way out: still signed in, and a reload shows it off, with the set-up open again.
    assert await signed_in(actor)
    status = (await actor.get("/api/auth/mfa")).json()
    assert status == {"totp_enabled": False, "recovery_codes_left": 0}
    assert said(await actor.get("/api/admin/whoami")) == (403, "mfa_required")
    assert said(await actor.post("/api/auth/mfa/totp/start")) == (200, None)


async def test_lost_new_recovery_codes(env: Env, make_actor: Any, clock: list[float]) -> None:
    actor = await make_actor(await env.user())
    secret, old = await actor.enroll()
    await lost(actor, "POST", "/api/auth/mfa/recovery-codes")

    assert await signed_in(actor)
    dead = await actor.post("/api/auth/mfa/stepup", {"code": old[0]})
    assert said(dead) == (400, "invalid_code")
    # The way out: a code from the app when the step-up is old, then new codes.
    await env.run("UPDATE sessions SET stepup_at = now() - interval '6 minutes'")
    refused = said(await actor.post("/api/auth/mfa/recovery-codes"))
    assert refused == (403, "stepup_required")
    code = {"code": next_code(clock, secret)}
    assert said(await actor.post("/api/auth/mfa/stepup", code)) == (200, None)
    codes = await actor.post("/api/auth/mfa/recovery-codes")
    assert len(codes.json()["recovery_codes"]) == 10


@pytest.mark.parametrize("path", ["mfa/verify", "mfa/stepup", "reauth/totp"])
async def test_a_lost_code_check_signs_this_browser_out(
    env: Env, make_actor: Any, clock: list[float], path: str
) -> None:
    user_id = await env.user("a@example.com", role="admin")
    actor = await make_actor(user_id)
    secret, _ = await actor.enroll()
    await lost(actor, "POST", f"/api/auth/{path}", {"code": next_code(clock, secret)})
    assert not await signed_in(actor)
    code = {"code": next_code(clock, secret)}
    assert await dead_session(actor, f"/api/auth/{path}", code) == ANONYMOUS

    again = await make_actor(user_id)
    code = {"code": next_code(clock, secret)}
    assert said(await again.post("/api/auth/mfa/verify", code)) == (200, None)


async def test_starting_and_reading_change_nothing_so_they_may_be_given_up(
    env: Env, make_actor: Any, clock: list[float]
) -> None:
    actor = await make_actor(await env.user("a@example.com", role="admin"))
    secret, codes = await actor.enroll()
    before = await env.row("SELECT * FROM mfa_totp")
    token = actor.token
    for method, path in [
        ("POST", "/api/auth/mfa/totp/start"),
        ("GET", "/api/auth/mfa"),
        ("GET", "/api/admin/whoami"),
        ("GET", "/api/auth/session"),
    ]:
        response = await actor.call(method, path)
        assert said(response) == (200, None)
        assert "set-cookie" not in response.headers
    assert actor.token == token
    assert await env.row("SELECT * FROM mfa_totp") == before
    assert await env.scalar("SELECT count(*) FROM mfa_recovery_codes WHERE used_at IS NULL") == 10
    assert said(await actor.post("/api/auth/mfa/stepup", {"code": codes[0]})) == (200, None)
    code = {"code": next_code(clock, secret)}
    assert said(await actor.post("/api/auth/mfa/stepup", code)) == (200, None)


async def test_a_set_up_overtaken_by_another_device_ends_in_totp_changed(
    env: Env, make_actor: Any, clock: list[float]
) -> None:
    """The one way a page's open set-up becomes ``totp_changed``: its own session stays valid."""
    user_id = await env.user()
    here, other = await make_actor(user_id), await make_actor(user_id)
    _, body = await started(here)
    secret, _ = await other.enroll()
    confirm = "/api/auth/mfa/totp/confirm"
    assert said(await here.post(confirm, body)) == (403, "stepup_required")
    code = {"code": next_code(clock, secret)}
    assert said(await here.post("/api/auth/mfa/stepup", code)) == (200, None)
    for _ in range(2):  # and every further try of the same set-up
        assert said(await here.post(confirm, body)) == (409, "totp_changed")
    assert said(await here.post("/api/auth/mfa/totp/start")) == (200, None)


# --- 503 ``busy`` after the commit ------------------------------------------------------------


@pytest.fixture
def stuck_release(monkeypatch: pytest.MonkeyPatch) -> Any:
    """Call it, and every slot given back meets a lock timeout, until its result is called. Taking
    one works."""
    original = limit_writes.system_statement

    async def statement(factory: Any, write: Any) -> Any:
        if isinstance(write, Insert):
            return await original(factory, write)
        raise OperationalError("UPDATE rate_limits", {}, psycopg.errors.LockNotAvailable("stuck"))

    def start() -> Any:
        monkeypatch.setattr(limit_writes, "system_statement", statement)
        return lambda: monkeypatch.setattr(limit_writes, "system_statement", original)

    return start


async def session_row(env: Env, user_id: UUID) -> Any:
    return await env.row(
        "SELECT id, reauth_at, stepup_at, mfa_at FROM sessions WHERE user_id = :u", u=user_id
    )


async def test_busy_from_turn_on_comes_after_it_is_on(
    env: Env, make_actor: Any, clock: list[float], stuck_release: Any
) -> None:
    actor = await make_actor(await env.user("a@example.com", role="admin"))
    secret, body = await started(actor)
    release = stuck_release()
    assert said(await actor.post("/api/auth/mfa/totp/confirm", body)) == BUSY
    release()

    status = (await actor.get("/api/auth/mfa")).json()
    assert status == {"totp_enabled": True, "recovery_codes_left": 10}
    # A second try cannot end well: it asks for a step-up, and the set-up is then out of date.
    refused = said(await actor.post("/api/auth/mfa/totp/confirm", body))
    assert refused == (403, "stepup_required")
    # The way out: still signed in; a code from the app, then new recovery codes.
    assert await signed_in(actor)
    assert said(await actor.get("/api/admin/whoami")) == (403, "mfa_required")
    code = {"code": next_code(clock, secret)}
    assert said(await actor.post("/api/auth/mfa/verify", code)) == (200, None)
    codes = await actor.post("/api/auth/mfa/recovery-codes")
    assert len(codes.json()["recovery_codes"]) == 10


@pytest.mark.parametrize("path", ["mfa/verify", "mfa/stepup", "reauth/totp"])
async def test_busy_from_a_code_check_comes_after_the_code_is_spent(
    env: Env, make_actor: Any, clock: list[float], stuck_release: Any, path: str
) -> None:
    user_id = await env.user("a@example.com", role="admin")
    actor = await make_actor(user_id)
    _, codes = await actor.enroll()
    before = await session_row(env, user_id)
    stuck_release()
    assert said(await actor.post(f"/api/auth/{path}", {"code": codes[0]})) == BUSY
    # The code is gone and gave nothing; the session is the same one, so a reload stays signed in.
    assert (await actor.get("/api/auth/mfa")).json()["recovery_codes_left"] == 9
    assert await session_row(env, user_id) == before
    refused = said(await actor.post(f"/api/auth/{path}", {"code": codes[0]}))
    assert refused == (400, "invalid_code")


async def test_busy_from_a_passkey_check_comes_after_the_session_is_replaced(
    penv: Env, stuck_release: Any
) -> None:
    client, device = await passkey_browser(penv), SoftAuthenticator()
    assert (await register(client, device)).status_code == 201
    user_id = await user_id_of(penv)
    before = await session_row(penv, user_id)
    begun = await client.post("/api/auth/passkeys/reauth/start")
    stuck_release()
    finish = {"credential": device.get(begun.json(), None)}
    assert said(await client.post("/api/auth/passkeys/reauth/finish", finish)) == BUSY
    assert (await session_row(penv, user_id)).id != before.id
    # The answer brought no new cookie: this browser is signed out.
    assert (await client.get("/api/auth/session")).json()["authenticated"] is False


async def test_busy_from_a_password_check_changed_nothing(
    env: Env, make_actor: Any, stuck_release: Any
) -> None:
    """It gives the slots back before it replaces the session: trying again is right."""
    user_id = await user_with_password(env, "a@example.com")
    actor = await make_actor(user_id)
    before = await session_row(env, user_id)
    stuck_release()
    assert said(await actor.post("/api/auth/reauth", {"password": PASSWORD})) == BUSY
    assert await session_row(env, user_id) == before


async def test_turn_off_and_new_codes_give_no_slot_back_so_busy_is_never_after_them(
    env: Env, make_actor: Any, clock: list[float], stuck_release: Any
) -> None:
    actor = await make_actor(await env.user())
    await actor.enroll()
    stuck_release()
    assert said(await actor.post("/api/auth/mfa/recovery-codes")) == (200, None)
    assert said(await actor.call("DELETE", "/api/auth/mfa/totp")) == (204, None)
