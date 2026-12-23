"""A session is replaced or created in the transaction of the change it belongs to (#1622).

So a database failure there loses nothing: two-factor is not on without its recovery codes and its
mail, a code is not spent for nothing, and the old session stays as it was, without new rights.
Each test runs the route's own statements and then lets the transaction fail, once before its
``COMMIT`` and once at it, and sends the same request again. What a commit whose answer was lost
leaves behind (``COMMITTED``) is the lost answer of ``test_auth_mfa_lost_answers.py``.
"""

import importlib
from collections.abc import Callable
from functools import partial
from typing import Any

import pytest

import classbeat.db.session as db_session
from authtools import Env, set_cookies
from classbeat import auth
from classbeat.auth import totp
from classbeat.auth.ratelimit import mfa_buckets
from flows import PASSWORD, Browser, reason, user_with_password
from mfatools import Actor, FakeNotifier, step_of
from oauthtools import fake as fake
from oauthtools import make_invite, sign_in_with, sign_up_with
from oauthtools import oenv as oenv
from oidcfake import FakeProviders
from passkeysignin import anonymous, sign_in_with_passkey, with_passkey
from passkeytools import penv as penv
from releasefake import PLANTED, connection_lost
from test_auth_reset_races import At, against_a_held_lock, against_a_location_event

pytestmark = pytest.mark.usefixtures("frozen_rate_windows")

CONFIRM = "/api/auth/mfa/totp/confirm"
CHECKS = ["mfa/verify", "mfa/stepup", "reauth/totp"]
BEFORE, REFUSED, COMMITTED = "before the commit", "commit refused", "committed, answer lost"
ROLLED_BACK = [BEFORE, REFUSED]
SESSIONS = (
    "SELECT array_agg(ARRAY[id::text, token_hash::text, reauth_at::text, mfa_at::text, "
    "stepup_at::text] ORDER BY id) FROM sessions"
)
TOTP = (
    "SELECT (SELECT array_agg(ARRAY[nonce::text, last_step::text]) FROM mfa_totp), "
    "(SELECT array_agg(ARRAY[code_hash::text, used_at::text] ORDER BY id) "
    "FROM mfa_recovery_codes), "
    "(SELECT count(*) FROM auth_events)"
)


class Failing:
    """``arm(...)``: the next transaction that calls ``module.name`` (a session replaced or
    created) loses its database, at the chosen moment. Once: the next request works."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.hits = 0  # 0: the next call fails
        self._monkeypatch = monkeypatch

    def arm(self, module: str, name: str, moment: str) -> None:
        target = f"classbeat.auth.{module}.{name}"
        original = getattr(importlib.import_module(f"classbeat.auth.{module}"), name)
        finish = db_session._Guard.finish
        armed: list[Any] = [None]

        async def replaced(db: Any, *args: Any, **kwargs: Any) -> Any:
            result = await original(db, *args, **kwargs)
            if self.hits == 0:
                self.hits += 1
                if moment == BEFORE:
                    raise connection_lost()
                armed[0] = db
            return result

        async def finished(guard: Any, ok: bool) -> None:
            if armed[0] is None or guard._session is not armed[0]:
                await finish(guard, ok)
                return
            assert ok
            armed[0] = None
            await finish(guard, moment == COMMITTED)
            raise connection_lost()

        self._monkeypatch.setattr(target, replaced)
        self._monkeypatch.setattr(db_session._Guard, "finish", finished)


@pytest.fixture
def failing(monkeypatch: pytest.MonkeyPatch) -> Failing:
    return Failing(monkeypatch)


def refused(response: Any) -> None:
    """An error the page reads as an unknown outcome, with no cookie and nothing of the error."""
    assert response.status_code == 500, response.text
    assert set_cookies(response) == []
    assert PLANTED not in response.text


async def set_up(actor: Actor) -> dict[str, str]:
    body = (await actor.post("/api/auth/mfa/totp/start")).json()
    code = totp.code_for_step(body["secret"], step_of(totp.clock()))
    return {"pending": body["pending"], "code": code}


async def authenticated(browser: Any) -> bool:
    return (await browser.get("/api/auth/session")).json()["authenticated"]


# --- turning two-factor on, and replacing it ----------------------------------------------------


@pytest.mark.parametrize("moment", ROLLED_BACK)
@pytest.mark.parametrize("replacing", [False, True])
async def test_two_factor_is_not_turned_on_without_its_session(
    env: Env,
    make_actor: Any,
    clock: list[float],
    notifier: FakeNotifier,
    failing: Failing,
    replacing: bool,
    moment: str,
) -> None:
    user_id = await env.user("a@example.com", role="admin")
    actor = await make_actor(user_id)
    if replacing:
        await actor.enroll()
        clock[0] += totp.PERIOD
    mailed = len(notifier.enrolled)
    body = await set_up(actor)
    before = await env.row(TOTP), await env.scalar(SESSIONS)

    failing.arm("mfa_routes", "rotate_session", moment)
    refused(await actor.post(CONFIRM, body))
    assert failing.hits == 1
    # Nothing happened, and nobody is told that it did.
    assert (await env.row(TOTP), await env.scalar(SESSIONS)) == before
    assert len(notifier.enrolled) == mailed
    assert await authenticated(actor)
    if not replacing:
        assert reason(await actor.get("/api/admin/whoami")) == "mfa_required"

    # The same set-up works when the database does: codes, mail and session.
    done = await actor.post(CONFIRM, body)
    assert done.status_code == 200, done.text
    assert len(done.json()["recovery_codes"]) == 10
    assert notifier.enrolled == [user_id] * (mailed + 1)
    assert (await actor.get("/api/admin/whoami")).status_code == 200


async def test_a_turn_on_whose_commit_was_not_answered_leaves_no_old_session(
    env: Env, make_actor: Any, clock: list[float], failing: Failing
) -> None:
    """The one case left: the server cannot know. The old session is gone, not raised, and the page
    says to sign in, use the app and make new codes (``mfa.unknown.on*``)."""
    user_id = await env.user("a@example.com")
    actor = await make_actor(user_id)
    started = (await actor.post("/api/auth/mfa/totp/start")).json()
    code = totp.code_for_step(started["secret"], step_of(totp.clock()))
    failing.arm("mfa_routes", "rotate_session", COMMITTED)
    refused(await actor.post(CONFIRM, {"pending": started["pending"], "code": code}))
    assert not await authenticated(actor)

    again = await make_actor(user_id)
    clock[0] += totp.PERIOD
    code = totp.code_for_step(started["secret"], step_of(clock[0]))
    assert (await again.post("/api/auth/mfa/stepup", {"code": code})).status_code == 200
    codes = await again.post("/api/auth/mfa/recovery-codes")
    assert len(codes.json()["recovery_codes"]) == 10


@pytest.mark.parametrize("replacing", [False, True])
async def test_a_session_ended_meanwhile_turns_nothing_on(
    env: Env, make_actor: Any, clock: list[float], notifier: FakeNotifier, replacing: bool
) -> None:
    """A reset or a sign-out elsewhere holds the user row; the turn-on waits for it, holding
    nothing that it needs (here the TOTP rows that ``admin mfa-reset`` deletes)."""
    user_id = await env.user("a@example.com")
    actor = await make_actor(user_id)
    if replacing:
        await actor.enroll()
        clock[0] += totp.PERIOD
    mailed = list(notifier.enrolled)
    body = await set_up(actor)
    ended = "DELETE FROM sessions WHERE user_id = :u"
    wiped = "DELETE FROM mfa_totp WHERE user_id = :u"
    statements = [wiped, ended] if replacing else [ended]
    response = await against_a_held_lock(env, user_id, actor.post(CONFIRM, body), *statements)
    expected = (409, "totp_changed") if replacing else (401, "not_authenticated")
    assert (response.status_code, reason(response)) == expected
    assert "recovery_codes" not in response.json()
    assert await env.scalar("SELECT count(*) FROM mfa_totp") == 0
    assert await env.scalar("SELECT count(*) FROM sessions") == 0
    assert notifier.enrolled == mailed


# --- a code check -------------------------------------------------------------------------------


@pytest.mark.parametrize("moment", ROLLED_BACK)
@pytest.mark.parametrize("kind", ["app", "recovery"])
@pytest.mark.parametrize("path", CHECKS)
async def test_a_code_is_not_spent_without_its_session(
    env: Env,
    make_actor: Any,
    clock: list[float],
    failing: Failing,
    path: str,
    kind: str,
    moment: str,
) -> None:
    user_id = await env.user("a@example.com", role="admin")
    secret, codes = await (await make_actor(user_id)).enroll()
    clock[0] += totp.PERIOD
    code = codes[0] if kind == "recovery" else totp.code_for_step(secret, step_of(clock[0]))
    actor = await make_actor(user_id)  # the next sign-in: no code yet
    before = await env.row(TOTP), await env.scalar(SESSIONS)

    failing.arm("mfa_routes", "rotate_session", moment)
    refused(await actor.post(f"/api/auth/{path}", {"code": code}))
    assert failing.hits == 1
    assert (await env.row(TOTP), await env.scalar(SESSIONS)) == before
    assert await authenticated(actor)
    assert reason(await actor.get("/api/admin/whoami")) == "mfa_required"
    # The failed try keeps its slots: no limit gets weaker.
    limiter = env.app.state.limiter
    pair = mfa_buckets(str(user_id), "127.0.0.1")[0]
    held = "SELECT count FROM rate_limits WHERE bucket_hash = :h"
    assert await env.scalar(held, h=limiter.bucket_hash(pair.limit, pair.value)) == 1

    old = actor.token
    assert (await actor.post(f"/api/auth/{path}", {"code": code})).status_code == 200
    assert actor.token != old
    assert (await actor.post(f"/api/auth/{path}", {"code": code})).status_code == 400  # spent


@pytest.mark.parametrize("path", CHECKS)
async def test_a_code_check_whose_commit_was_not_answered_leaves_no_old_session(
    env: Env, make_actor: Any, clock: list[float], failing: Failing, path: str
) -> None:
    user_id = await env.user("a@example.com", role="admin")
    _, codes = await (await make_actor(user_id)).enroll()
    actor = await make_actor(user_id)
    failing.arm("mfa_routes", "rotate_session", COMMITTED)
    refused(await actor.post(f"/api/auth/{path}", {"code": codes[0]}))
    assert not await authenticated(actor)


@pytest.mark.parametrize("path", CHECKS)
async def test_a_code_for_a_session_ended_meanwhile_is_not_spent(
    env: Env, make_actor: Any, clock: list[float], path: str
) -> None:
    user_id = await env.user("a@example.com", role="admin")
    _, codes = await (await make_actor(user_id)).enroll()
    actor = await make_actor(user_id)
    response = await against_a_held_lock(
        env,
        user_id,
        actor.post(f"/api/auth/{path}", {"code": codes[0]}),
        "DELETE FROM sessions WHERE user_id = :u",
    )
    assert (response.status_code, reason(response)) == (401, "not_authenticated")
    unused = "SELECT count(*) FROM mfa_recovery_codes WHERE used_at IS NULL"
    assert await env.scalar(unused) == 10


@pytest.mark.parametrize("body", [{"code": "000000"}, {"code": "123456", "pending": "x"}])
async def test_an_account_deleted_meanwhile_is_signed_out(
    env: Env, make_actor: Any, clock: list[float], body: dict[str, str]
) -> None:
    user_id = await env.user("a@example.com")
    actor = await make_actor(user_id)
    if "pending" not in body:
        await actor.enroll()
    path = CONFIRM if "pending" in body else "/api/auth/mfa/verify"
    response = await against_a_held_lock(
        env, user_id, actor.post(path, body), "DELETE FROM users WHERE id = :u"
    )
    assert (response.status_code, reason(response)) == (401, "not_authenticated")


@pytest.mark.parametrize("act", ["confirm", "verify"])
async def test_a_location_event_on_the_same_session_does_not_deadlock(
    penv: Env, clock: list[float], monkeypatch: pytest.MonkeyPatch, act: str
) -> None:
    """The middleware holds the session row and then needs the user row for its event's foreign
    key; the route holds the user row and waits for the session row."""
    await user_with_password(penv)
    here = At(penv)
    assert (await here.sign_in("user@example.com")).status_code == 200
    started = (await here.post("/api/auth/mfa/totp/start")).json()
    code = totp.code_for_step(started["secret"], step_of(clock[0]))
    path, body = CONFIRM, {"pending": started["pending"], "code": code}
    if act == "verify":
        codes = (await here.post(CONFIRM, body)).json()["recovery_codes"]
        path, body = "/api/auth/mfa/verify", {"code": codes[0]}
    elsewhere = here.elsewhere(penv)

    async def change(env: Env) -> Any:
        here.env = env
        return await here.post(path, body)

    moved, done = await against_a_location_event(penv, monkeypatch, elsewhere, change)
    assert (moved.status_code, done.status_code) == (200, 200), done.text
    assert await penv.scalar("SELECT count(*) FROM sessions") == 1


# --- the routes that already had one transaction -------------------------------------------------


async def rolled_back(
    env: Env,
    failing: Failing,
    target: tuple[str, str],
    moment: str,
    send: Callable[[], Any],
    works: int = 200,
) -> None:
    """``send`` fails with nothing written and no cookie; sent again, it works."""
    changed = (
        "SELECT (SELECT count(*) FROM known_devices), (SELECT count(*) FROM auth_events), "
        "(SELECT array_agg(last_used_at::text) FROM webauthn_credentials)"
    )
    names = (f"{auth.SESSION_COOKIE}=", f"{auth.DEVICE_COOKIE}=")
    failing.hits = 0
    before = await env.scalar(SESSIONS), await env.row(changed)
    failing.arm(*target, moment)
    response = await send()
    assert response.status_code == 500, response.text
    assert not [cookie for cookie in set_cookies(response) if cookie.startswith(names)]
    assert failing.hits == 1
    assert (await env.scalar(SESSIONS), await env.row(changed)) == before
    assert (await send()).status_code == works


@pytest.mark.parametrize("moment", ROLLED_BACK)
async def test_a_password_sign_in_and_reauth_are_one_commit(
    env: Env, failing: Failing, moment: str
) -> None:
    await user_with_password(env)
    browser = Browser(env)
    await rolled_back(
        env,
        failing,
        ("signin_routes", "start_session"),
        moment,
        lambda: browser.sign_in("user@example.com"),
    )
    await rolled_back(
        env,
        failing,
        ("signin_routes", "rotate_session"),
        moment,
        lambda: browser.post("/api/auth/reauth", {"password": PASSWORD}),
    )


@pytest.mark.parametrize("moment", ROLLED_BACK)
async def test_a_passkey_sign_in_and_reauth_are_one_commit(
    penv: Env, failing: Failing, moment: str
) -> None:
    holder = await with_passkey(penv)
    browser = anonymous(penv)
    await rolled_back(
        penv,
        failing,
        ("passkey_signin_session", "start_session"),
        moment,
        lambda: sign_in_with_passkey(browser, holder),
    )
    assert await penv.scalar("SELECT last_used_at FROM webauthn_credentials") is not None

    async def reauth() -> Any:
        begun = await browser.post("/api/auth/passkeys/reauth/start")
        credential = holder.device.get(begun.json(), None)
        return await browser.post("/api/auth/passkeys/reauth/finish", {"credential": credential})

    await rolled_back(penv, failing, ("passkey_reauth_session", "rotate_session"), moment, reauth)


@pytest.mark.parametrize("moment", ROLLED_BACK)
async def test_a_provider_sign_in_and_reauth_are_one_commit(
    oenv: Env, fake: FakeProviders, failing: Failing, moment: str
) -> None:
    browser = Browser(oenv)
    invite = await make_invite(oenv)
    assert (await sign_up_with(browser, fake, "github", invite=invite)).status_code == 303
    for purpose, name in [("sign_in", "start_session"), ("reauth", "rotate_session")]:
        await rolled_back(
            oenv,
            failing,
            ("oauth_outcomes", name),
            moment,
            partial(sign_in_with, browser, fake, "github", purpose=purpose),
            works=303,
        )
    assert await authenticated(browser)
