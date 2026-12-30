"""One browser with several tabs, whose answers arrive when the test says so (#1685, #1695).

A browser stores and deletes a cookie by its name, in the order the answers arrive. ``Tabs`` is that
browser: one real cookie jar for every tab.
"""

from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest

from authtools import ORIGIN, Env
from classbeat import auth
from classbeat.auth import passkey_reauth_routes
from flows import PASSWORD, user_with_password
from webauthnfake import SoftAuthenticator

EMAIL, OTHER = "user@example.com", "other@example.com"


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
