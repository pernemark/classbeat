"""Answers that arrive out of order in one browser (#1685, ADR 0003 amendment of 2026-12-25).

A browser stores and deletes a cookie by its name, in the order the answers arrive. So an answer to
a request sent with a session that has ended, arriving after a newer sign-in in the same browser,
must not touch the session cookie. ``Tabs`` is that browser: one real cookie jar, whose answers
arrive when the test says so.
"""

from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from fastapi.routing import iter_route_contexts

from authtools import ORIGIN, Env, set_cookies
from classbeat import auth
from classbeat.auth import passkey_reauth_routes
from classbeat.auth.cookies import CSRF_COOKIE
from flows import PASSWORD, reason, user_with_password
from passkeytools import penv as penv
from webauthnfake import SoftAuthenticator

EMAIL, OTHER = "user@example.com", "other@example.com"
ENDED = {
    "expired": "UPDATE sessions SET expires_at = now() - interval '1 second'",
    "idle": "UPDATE sessions SET last_seen_at = now() - interval '8 days'",
    "disabled": "UPDATE users SET disabled_at = now() WHERE email = 'user@example.com'",
    "revoked": "DELETE FROM sessions",
}


class Tabs:
    """The tabs of one browser: they share the cookie jar (``http.cookiejar``, through httpx)."""

    def __init__(self, env: Env) -> None:
        self.env = env
        self.jar = httpx.Cookies()

    async def answer(self, method: str, path: str, json: Any = None, csrf: str = "") -> Any:
        """The server's answer to a request sent now; it has not arrived in the browser yet."""
        headers = {"Origin": ORIGIN} | ({"X-CSRF-Token": csrf} if csrf else {})
        request = httpx.Request(method, f"{ORIGIN}{path}", json=json, headers=headers)
        self.jar.set_cookie_header(request)
        self.env.client.cookies.clear()  # the shared client's own jar plays no part
        return await self.env.client.send(request)

    def arrives(self, response: httpx.Response) -> httpx.Response:
        self.jar.extract_cookies(response)
        return response

    async def get(self, path: str) -> httpx.Response:
        return self.arrives(await self.answer("GET", path))

    async def state(self) -> dict[str, Any]:
        return (await self.get("/api/auth/session")).json()

    async def answer_to_post(self, path: str, json: Any = None) -> httpx.Response:
        return await self.answer("POST", path, json, (await self.state())["csrf_token"])

    async def post(self, path: str, json: Any = None) -> httpx.Response:
        return self.arrives(await self.answer_to_post(path, json))

    async def sign_in(self, email: str = EMAIL) -> None:
        response = await self.post("/api/auth/login", {"email": email, "password": PASSWORD})
        assert response.status_code == 200, response.text

    @property
    def session(self) -> str | None:
        """Which session cookie the browser holds: a digest, so no failure prints a value."""
        value = self.jar.get(auth.SESSION_COOKIE)
        return None if value is None else auth.token_hash(value).hex()[:12]

    async def who(self) -> str | None:
        state = await self.state()
        return state["user"]["email"] if state["authenticated"] else None


async def signed_in(env: Env) -> Tabs:
    """Signed in as ``EMAIL``; ``OTHER`` has an account too."""
    await user_with_password(env, EMAIL)
    await user_with_password(env, OTHER)
    tabs = Tabs(env)
    await tabs.sign_in()
    return tabs


def once(original: Callable[..., Awaitable[Any]], meanwhile: Callable[[], Awaitable[object]]):
    """``original``, with ``meanwhile`` run after its first call returns."""
    pending = [meanwhile]

    async def wrapper(*args: Any, **kwargs: Any) -> Any:
        result = await original(*args, **kwargs)
        if pending:
            await pending.pop()()
        return result

    return wrapper


# --- a session that ended (AC1) -----------------------------------------------------------------


@pytest.mark.parametrize("ended", ENDED)
@pytest.mark.parametrize(
    ("path", "status"), [("/api/auth/sessions", 401), ("/api/auth/session", 200)]
)
async def test_a_late_answer_for_an_ended_session_leaves_a_newer_sign_in(
    env: Env, ended: str, path: str, status: int
) -> None:
    tabs = await signed_in(env)
    await env.run(ENDED[ended])
    late = await tabs.answer("GET", path)
    assert late.status_code == status
    await tabs.sign_in(OTHER)
    newer = tabs.session

    tabs.arrives(late)

    assert tabs.session == newer
    assert await tabs.who() == OTHER


@pytest.mark.parametrize("ended", ENDED)
async def test_the_cookie_of_an_ended_session_stays_and_grants_nothing(
    env: Env, ended: str
) -> None:
    """AC2: signed out at once and for good, although the browser still sends the dead cookie; and
    that cookie neither stands in the way of the next sign-in nor passes anything on to it."""
    tabs = await signed_in(env)
    dead = tabs.session
    await env.run("UPDATE sessions SET mfa_at = now(), stepup_at = now()")
    await env.run(ENDED[ended])
    for _ in range(2):  # the row found and deleted, then no row at all
        refused = await tabs.get("/api/auth/sessions")
        assert (refused.status_code, reason(refused)) == (401, "not_authenticated")
        assert await tabs.who() is None
        assert tabs.session == dead
    assert await env.scalar("SELECT count(*) FROM sessions") == 0

    await env.run("UPDATE users SET disabled_at = NULL")
    assert await tabs.who() is None  # a user enabled again does not get the old session back
    await tabs.sign_in()
    assert tabs.session not in (None, dead)
    row = await env.row("SELECT mfa_at, stepup_at, count(*) OVER () AS n FROM sessions")
    assert (row.mfa_at, row.stepup_at, row.n) == (None, None, 1)


async def test_no_route_touches_the_session_cookie_of_an_ended_session(env: Env) -> None:
    """Every route of the app, sent with a session that has just expired."""
    tabs = Tabs(env)
    csrf = (await tabs.state())["csrf_token"]
    user_id = await env.user()
    routes = {
        (method, context.path or getattr(context.original_route, "path", ""))
        for context in iter_route_contexts(env.app.routes)
        for method in getattr(context.original_route, "methods", None) or ()
    }
    assert ("POST", "/api/auth/logout") in routes
    touched, resolved = [], 0
    for method, path in sorted(routes):
        issued = await env.login(user_id)
        await env.run(ENDED["expired"])
        cookies = f"{auth.SESSION_COOKIE}={issued.token}; {CSRF_COOKIE}={csrf}"
        response = await env.client.request(
            method,
            path.replace("{", "").replace("}", ""),
            headers={"Origin": ORIGIN, "X-CSRF-Token": csrf, "Cookie": cookies},
            json=None if method in ("GET", "HEAD") else {},
        )
        env.client.cookies.clear()
        if any(cookie.startswith(auth.SESSION_COOKIE) for cookie in set_cookies(response)):
            touched.append((method, path, response.status_code))
        resolved += await env.scalar("SELECT count(*) FROM sessions") == 0
        await env.run("DELETE FROM sessions")
    assert touched == []
    assert resolved > 100  # the refusal really ran: it deletes the row


# --- a session that ends while its request runs --------------------------------------------------


async def reauthentication(
    tabs: Tabs,
    monkeypatch: pytest.MonkeyPatch,
    method: str,
    meanwhile: Callable[[], Awaitable[object]],
) -> httpx.Response:
    """The answer to a re-authentication, with ``meanwhile`` run after its proof was checked or
    looked up and before the session is replaced."""
    if method == "password":
        hasher = tabs.env.app.state.password_hasher
        monkeypatch.setattr(hasher, "verify", once(hasher.verify, meanwhile))
        return await tabs.answer_to_post("/api/auth/reauth", {"password": PASSWORD})
    device = SoftAuthenticator()
    created = device.create((await tabs.post("/api/auth/passkeys/register/start")).json())
    done = await tabs.post("/api/auth/passkeys/register/finish", {"credential": created})
    assert done.status_code == 201, done.text
    find = passkey_reauth_routes.find_own_credential
    monkeypatch.setattr(passkey_reauth_routes, "find_own_credential", once(find, meanwhile))
    options = (await tabs.post("/api/auth/passkeys/reauth/start")).json()
    credential = device.get(options, None)
    return await tabs.answer_to_post("/api/auth/passkeys/reauth/finish", {"credential": credential})


@pytest.mark.parametrize("method", ["password", "passkey"])
async def test_the_loser_of_two_reauthentications_keeps_the_winners_cookie(
    penv: Env, monkeypatch: pytest.MonkeyPatch, method: str
) -> None:
    """Two tabs re-authenticate at once: one replaces the session, the other finds it gone. That
    401 arrives last."""
    tabs = await signed_in(penv)

    async def the_other_tab() -> None:
        won = await tabs.post("/api/auth/reauth", {"password": PASSWORD})
        assert won.status_code == 200, won.text

    late = await reauthentication(tabs, monkeypatch, method, the_other_tab)
    assert (late.status_code, reason(late)) == (401, "not_authenticated")
    winner = tabs.session

    tabs.arrives(late)

    assert tabs.session == winner
    assert await tabs.who() == EMAIL


@pytest.mark.parametrize("method", ["password", "passkey"])
async def test_a_late_reauthentication_of_a_revoked_session_leaves_a_newer_sign_in(
    penv: Env, monkeypatch: pytest.MonkeyPatch, method: str
) -> None:
    tabs = await signed_in(penv)

    async def revoked() -> None:
        await penv.run(ENDED["revoked"])

    late = await reauthentication(tabs, monkeypatch, method, revoked)
    assert (late.status_code, reason(late)) == (401, "not_authenticated")
    await tabs.sign_in(OTHER)
    newer = tabs.session

    tabs.arrives(late)

    assert tabs.session == newer
    assert await tabs.who() == OTHER


# --- signing out (AC2) --------------------------------------------------------------------------


@pytest.mark.parametrize("path", ["/api/auth/logout", "/api/auth/logout-all"])
async def test_signing_out_takes_the_cookie_out_of_the_browser(env: Env, path: str) -> None:
    tabs = await signed_in(env)
    assert (await tabs.post(path)).status_code == 204
    assert tabs.session is None
    assert await tabs.who() is None
    assert await env.scalar("SELECT count(*) FROM sessions") == 0


async def test_a_sign_out_of_an_ended_session_leaves_a_newer_sign_in(env: Env) -> None:
    """Pressed on a page whose session has expired: there is nothing to end, so nothing to clear.
    The page's CSRF token is that session's, so the first answer is a 403; the page repeats it."""
    tabs = await signed_in(env)
    csrf = (await tabs.state())["csrf_token"]
    await env.run(ENDED["expired"])
    refused = await tabs.answer("POST", "/api/auth/logout", None, csrf)
    assert (refused.status_code, reason(refused)) == (403, "csrf_token_invalid")
    repeated = await tabs.answer_to_post("/api/auth/logout")
    assert repeated.status_code == 204
    assert await tabs.who() is None
    await tabs.sign_in(OTHER)
    tabs.arrives(refused)
    tabs.arrives(repeated)
    assert await tabs.who() == OTHER
