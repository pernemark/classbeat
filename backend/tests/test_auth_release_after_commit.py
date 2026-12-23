"""A rate-limit slot that cannot be given back never undoes a committed change (#1610).

Every route that gives slots back after its commit does it through
``flowtools.give_back_after_commit``: the answer, its cookies and its mails go out, the failure is
logged without values, and the slot stays taken. A route that gives them back before it commits
awaits the release itself, and its 503 ``busy`` is true: nothing happened. ``SITES`` lists both.
The two-factor and re-authentication sessions are in ``test_auth_mfa_lost_answers.py``.
"""

import ast
import asyncio
import logging
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from uuid import UUID

import psycopg
import pytest
from sqlalchemy.exc import OperationalError

import classbeat
from authtools import Env, running_env
from classbeat import auth
from classbeat.auth import mfa, totp
from classbeat.auth.flowtools import give_back_after_commit
from classbeat.auth.passkey_limits import failure_account_buckets, failure_ip_buckets
from classbeat.auth.ratelimit import (
    SIGN_IN_IP,
    Bucket,
    connect_buckets,
    mfa_buckets,
    password_buckets,
    spotify_start_buckets,
)
from flows import PASSWORD, Browser, only_user_id, reason, signed_in, user_with_password
from gatewayfake import EMAIL as SWEDEBEAT_EMAIL
from gatewayfake import GATEWAY_SETTINGS
from gatewayfake import PASSWORD as SWEDEBEAT_PASSWORD
from mfatools import Actor, step_of
from mowlfake import EMAIL as MOWL_EMAIL
from mowlfake import PASSWORD as MOWL_PASSWORD
from oauthtools import make_invite, sign_up_with
from oidcfake import FakeProviders
from oidctools import FakePlayer, oidc_env
from passkeysignin import anonymous, sign_in_with_passkey, with_passkey
from passkeytools import HOME, mails
from passkeytools import penv as penv
from preftools import use_swedebeat
from releasefake import FAILURES, PLANTED, StuckRelease, lock_timeout
from releasefake import stuck_release as stuck_release
from smtpfake import SmtpFake
from spotifytools import Spot

pytestmark = pytest.mark.usefixtures("frozen_rate_windows")

LOCAL = "127.0.0.1"
EMAIL = "user@example.com"
CONFIRM = "/api/auth/mfa/totp/confirm"
ENROLLED = "SELECT count(*) FROM auth_events WHERE kind IN ('totp_enrolled', 'totp_replaced')"


async def taken(env: Env, buckets: list[Bucket]) -> list[object]:
    limiter = env.app.state.limiter
    sql = "SELECT coalesce(sum(count), 0) FROM rate_limits WHERE bucket_hash = :h"
    return [await env.scalar(sql, h=limiter.bucket_hash(b.limit, b.value)) for b in buckets]


async def set_up(actor: Actor) -> dict[str, str]:
    body = (await actor.post("/api/auth/mfa/totp/start")).json()
    code = totp.code_for_step(body["secret"], step_of(totp.clock()))
    return {"pending": body["pending"], "code": code}


async def actor_of(env: Env, user_id: UUID) -> Actor:
    """``make_actor`` for an app other than ``env`` (here the one whose mail can be read)."""
    return Actor(env, (await env.login(user_id)).token, env.client)


# --- turning two-factor on ---------------------------------------------------------------------


@pytest.mark.parametrize("failure", sorted(FAILURES))
@pytest.mark.parametrize("replacing", [False, True])
async def test_turning_on_or_replacing_two_factor_keeps_its_codes_and_its_mail(
    menv: Env,
    smtp: SmtpFake,
    clock: list[float],
    stuck_release: StuckRelease,
    caplog: pytest.LogCaptureFixture,
    failure: str,
    replacing: bool,
) -> None:
    user_id = await menv.user(EMAIL)
    actor = await actor_of(menv, user_id)
    if replacing:
        await actor.enroll()
        clock[0] += totp.PERIOD
        assert len(await mails(smtp, EMAIL)) == 1
    body = await set_up(actor)
    earlier = len(smtp.to(EMAIL))
    stuck_release.stick(FAILURES[failure])
    done = await actor.post(CONFIRM, body)

    assert done.status_code == 200, done.text
    codes = done.json()["recovery_codes"]
    assert len(codes) == 10
    assert stuck_release.tries == 1
    assert len(await mails(smtp, EMAIL, earlier + 1)) == earlier + 1
    assert await menv.scalar(ENROLLED) == earlier + 1
    assert (await actor.get("/api/auth/session")).json()["authenticated"] is True
    assert await taken(menv, mfa_buckets(str(user_id), LOCAL)) == [1, 1, 1]  # none given back
    assert "rate limit slot not given back" in caplog.text
    for secret in (PLANTED, EMAIL, body["code"], body["pending"], *codes):
        assert secret not in caplog.text


async def test_the_codes_of_a_session_ended_meanwhile_come_with_the_401_all_the_same(
    menv: Env,
    smtp: SmtpFake,
    clock: list[float],
    stuck_release: StuckRelease,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def gone(*_: object, **__: object) -> Any:
        raise auth.SessionGone

    actor = await actor_of(menv, await menv.user(EMAIL))
    body = await set_up(actor)
    monkeypatch.setattr("classbeat.auth.mfa_routes.rotate_session", gone)
    stuck_release.stick()
    done = await actor.post(CONFIRM, body)
    assert (done.status_code, reason(done)) == (401, "not_authenticated")
    assert len(done.json()["recovery_codes"]) == 10
    assert len(await mails(smtp, EMAIL)) == 1


async def test_a_real_lock_on_the_row_does_not_lose_the_codes(
    menv: Env,
    smtp: SmtpFake,
    clock: list[float],
    app_database_url: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """End to end: another transaction holds the bucket row past the role's 5 s lock timeout."""
    user_id = await menv.user(EMAIL)
    actor = await actor_of(menv, user_id)
    body = await set_up(actor)
    pair = mfa_buckets(str(user_id), LOCAL)[0]
    digest = menv.app.state.limiter.bucket_hash(pair.limit, pair.value)
    url = app_database_url.replace("postgresql+psycopg://", "postgresql://")
    original = mfa.confirm_enrollment
    async with await psycopg.AsyncConnection.connect(url) as holder:

        async def confirm(*args: Any) -> Any:
            await holder.execute(
                "SELECT 1 FROM rate_limits WHERE bucket_hash = %s FOR UPDATE", (digest,)
            )
            return await original(*args)

        monkeypatch.setattr(mfa, "confirm_enrollment", confirm)
        done = await asyncio.wait_for(actor.post(CONFIRM, body), 30)
        await holder.rollback()
    assert done.status_code == 200, done.text
    assert len(done.json()["recovery_codes"]) == 10
    assert len(await mails(smtp, EMAIL)) == 1
    assert await taken(menv, mfa_buckets(str(user_id), LOCAL)) == [1, 1, 1]


async def test_a_slot_not_given_back_counts_against_the_limit(
    env: Env, make_actor: Any, clock: list[float], stuck_release: StuckRelease
) -> None:
    """AC2: five in five minutes: the success that kept its slot and four wrong codes."""
    actor = await make_actor(await env.user(EMAIL, role="admin"))
    _, codes = await actor.enroll()
    verify = "/api/auth/mfa/verify"
    stuck_release.stick()
    assert (await actor.post(verify, {"code": codes[0]})).status_code == 200
    stuck_release.free()
    answers = [(await actor.post(verify, {"code": "000000"})).status_code for _ in range(5)]
    assert answers == [400, 400, 400, 400, 429]
    # A right code is refused too, unspent.
    assert (await actor.post(verify, {"code": codes[1]})).status_code == 429
    assert (await actor.get("/api/auth/mfa")).json()["recovery_codes_left"] == 9


# --- the other routes that give slots back after their commit -----------------------------------


async def test_a_password_sign_in_brings_its_cookies(env: Env, stuck_release: StuckRelease) -> None:
    await user_with_password(env, EMAIL)
    browser = Browser(env)
    stuck_release.stick()
    assert (await browser.sign_in(EMAIL)).status_code == 200
    assert stuck_release.tries == 1
    assert (await browser.get("/api/auth/session")).json()["authenticated"] is True
    assert auth.DEVICE_COOKIE in browser.cookies
    assert await taken(env, password_buckets(EMAIL, LOCAL, known_device=False)) == [1, 1, 1]


async def test_a_passkey_sign_in_brings_its_cookie(penv: Env, stuck_release: StuckRelease) -> None:
    holder = await with_passkey(penv)
    browser = anonymous(penv)
    stuck_release.stick()
    done = await sign_in_with_passkey(browser, holder)
    assert done.status_code == 200, done.text
    assert stuck_release.tries == 2  # the address and the account, each on its own
    assert (await browser.get("/api/auth/session")).json()["authenticated"] is True
    buckets = [
        *failure_ip_buckets(HOME),
        *failure_account_buckets(str(holder.user_id), known_device=False),
    ]
    assert await taken(penv, buckets) == [1, 1]


async def test_a_password_reset_mails_its_notice(
    menv: Env, smtp: SmtpFake, stuck_release: StuckRelease
) -> None:
    await user_with_password(menv, EMAIL)
    await Browser(menv).post("/api/auth/password/reset/request", {"email": EMAIL})
    [request] = await mails(smtp, EMAIL)
    stuck_release.stick()
    body = {"token": request.token(), "password": "a brand new passphrase", "keep_methods": []}
    done = await Browser(menv).post("/api/auth/password/reset/complete", body)
    assert (done.status_code, done.json()) == (200, {"status": "ok"})
    assert stuck_release.tries == 1
    assert len(await mails(smtp, EMAIL, 2)) == 2
    assert await taken(menv, [Bucket(SIGN_IN_IP, LOCAL)]) == [1]


async def test_an_email_revert_mails_the_way_back_in(
    menv: Env, smtp: SmtpFake, stuck_release: StuckRelease
) -> None:
    """The mail carries the only link to a new password: the revert cleared the old one."""
    browser, new = await signed_in(menv, EMAIL), "attacker@example.net"
    await browser.post("/api/auth/email/change", {"new_email": new})
    [asked] = [m for m in await mails(smtp, new) if "/email-change#token=" in m.text]
    confirmed = await browser.post("/api/auth/email/confirm", {"token": asked.token()})
    assert confirmed.status_code == 200
    [notice] = [m for m in await mails(smtp, EMAIL) if "/email-revert#token=" in m.text]
    before = len(smtp.to(EMAIL))
    stuck_release.stick()
    done = await Browser(menv).post("/api/auth/email/revert", {"token": notice.token()})
    assert (done.status_code, done.json()) == (200, {"status": "reverted"})
    assert stuck_release.tries == 1
    assert "/reset#token=" in (await mails(smtp, EMAIL, before + 1))[-1].text


async def test_the_player_gets_its_token_for_a_code_that_is_spent(
    clean_auth: None, app_database_url: str, kek_dir: Path, stuck_release: StuckRelease
) -> None:
    async with oidc_env(app_database_url, kek_dir) as env:
        session = (await env.login(await env.user())).token
        player = FakePlayer(env)
        code = await player.code_for(session)
        stuck_release.stick()
        answer = await player.token(code)
        assert answer.status_code == 200, answer.text
        assert stuck_release.tries == 1
        await player.verify(answer.json()["id_token"])


async def connected_events(env: Env) -> object:
    return await env.scalar("SELECT count(*) FROM auth_events WHERE kind = 'connection_connected'")


@pytest.mark.usefixtures("mowl_api")
async def test_a_mowl_connect_is_shown_and_recorded(
    env: Env, make_actor: Any, stuck_release: StuckRelease
) -> None:
    user_id = await env.user(EMAIL)
    actor = await make_actor(user_id)
    stuck_release.stick()
    body = {"email": MOWL_EMAIL, "password": MOWL_PASSWORD}
    done = await actor.post("/api/connections/mowl", body)
    assert (done.status_code, done.json()["status"]) == (200, "connected")
    assert stuck_release.tries == 1
    assert await connected_events(env) == 1
    assert await taken(env, connect_buckets("mowl", str(user_id), LOCAL, MOWL_EMAIL)) == [1, 1, 1]


@pytest.fixture
async def swedebeat(clean_auth: None, app_database_url: str) -> AsyncIterator[Env]:
    async with running_env(app_database_url, swedebeat_enabled=True, **GATEWAY_SETTINGS) as env:
        yield env


@pytest.mark.usefixtures("gateway_api")
async def test_a_swedebeat_connect_is_shown_and_recorded(
    swedebeat: Env, stuck_release: StuckRelease
) -> None:
    browser = await signed_in(swedebeat, EMAIL)
    await use_swedebeat(swedebeat.factory, await only_user_id(swedebeat))
    stuck_release.stick()
    body = {"email": SWEDEBEAT_EMAIL, "password": SWEDEBEAT_PASSWORD, "force": True}
    done = await browser.post("/api/connections/swedebeat", body)
    assert (done.status_code, done.json()["status"]) == (200, "connected")
    assert stuck_release.tries == 1
    assert await connected_events(swedebeat) == 1


async def test_a_spotify_callback_returns_to_the_account_page(
    spot: Spot, stuck_release: StuckRelease
) -> None:
    actor = await spot.actor(EMAIL)
    query = spot.approve(await spot.start(actor))
    stuck_release.stick()
    assert await spot.callback(actor, query) == {"result": "connected"}
    assert stuck_release.tries == 1
    assert await connected_events(spot.env) == 1
    assert await taken(spot.env, spotify_start_buckets(str(spot.user_id(actor)), LOCAL)) == [1, 1]


# --- the routes that give them back before they commit: ``busy`` is a refusal --------------------


async def test_a_busy_sign_up_confirmation_created_nothing_and_can_be_repeated(
    menv: Env, smtp: SmtpFake, stuck_release: StuckRelease
) -> None:
    sign_up = {"email": EMAIL, "password": PASSWORD, "invite_code": await make_invite(menv)}
    await Browser(menv).post("/api/auth/signup", sign_up)
    [mail] = await mails(smtp, EMAIL)
    await repeatable(
        menv, Browser(menv), {"token": mail.token(), "password": PASSWORD}, stuck_release
    )


async def test_a_busy_provider_confirmation_created_nothing_and_can_be_repeated(
    oenv: Env, fake: FakeProviders, smtp: SmtpFake, stuck_release: StuckRelease
) -> None:
    browser = Browser(oenv)
    await sign_up_with(browser, fake, "microsoft", invite=await make_invite(oenv))
    await browser.post("/api/auth/oauth/pending/email", {"email": EMAIL})
    [mail] = await mails(smtp, EMAIL)
    await repeatable(oenv, browser, {"token": mail.token()}, stuck_release)


async def repeatable(env: Env, browser: Browser, body: Any, stuck: StuckRelease) -> None:
    confirm = "/api/auth/signup/confirm"
    stuck.stick()
    refused = await browser.post(confirm, body)
    assert (refused.status_code, reason(refused)) == (503, "busy")
    assert await env.scalar("SELECT count(*) FROM users") == 0
    stuck.free()
    assert (await browser.post(confirm, body)).status_code == 200
    assert await env.scalar("SELECT count(*) FROM users") == 1


# --- the helper, and every place that gives a slot back -----------------------------------------


@pytest.mark.parametrize("error", [asyncio.CancelledError(), ValueError("not a system write")])
async def test_only_a_database_that_did_not_do_the_write_is_forgiven(error: BaseException) -> None:
    async def release() -> None:
        raise error

    with pytest.raises(type(error)):
        await give_back_after_commit(release())


@pytest.mark.parametrize("failure", ["lost", "pool"])
async def test_an_error_that_is_not_a_lock_timeout_is_logged_as_an_error(
    caplog: pytest.LogCaptureFixture, failure: str
) -> None:
    async def release() -> None:
        raise FAILURES[failure]()

    await give_back_after_commit(release())
    [record] = caplog.records
    assert record.levelno == logging.ERROR
    assert record.exc_info is None
    assert PLANTED not in caplog.text


async def test_the_fake_failure_is_the_real_one() -> None:
    failure = lock_timeout()
    assert isinstance(failure, OperationalError)
    assert getattr(failure.orig, "sqlstate", None) == "55P03"


AFTER, BEFORE = "after the commit", "before the commit"
SITES = {
    ("auth/email_revert_routes.py", "revert_email"): [AFTER],
    ("auth/mfa_routes.py", "_verify_code"): [AFTER],
    ("auth/mfa_routes.py", "confirm_enrollment"): [AFTER],
    ("auth/oauth_handoff.py", "confirm_provider_signup"): [BEFORE],
    ("auth/oidc/token_routes.py", "token"): [AFTER],
    ("auth/passkey_reauth_routes.py", "reauth_finish"): [AFTER],
    ("auth/passkey_signin_routes.py", "signin_finish"): [AFTER, AFTER],
    ("auth/reset_routes.py", "complete_reset"): [AFTER],
    ("auth/signin_routes.py", "reauthenticate"): [BEFORE],
    ("auth/signin_routes.py", "sign_in"): [AFTER],
    ("auth/signup_routes.py", "confirm_sign_up"): [BEFORE],
    ("connections/routes.py", "connect_mowl_route"): [AFTER],
    # The first gives the slots back for a refusal of this server's key: nothing was stored.
    ("connections/swedebeat_routes.py", "connect_swedebeat_route"): [BEFORE, AFTER],
    ("spotify/routes.py", "spotify_callback"): [AFTER],
}


def _name(node: ast.expr) -> str:
    return node.attr if isinstance(node, ast.Attribute) else getattr(node, "id", "")


def _gives_back(node: ast.AST) -> bool:
    """``<attempt>.succeed()``, or ``<...>.limiter.release(...)``."""
    if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute):
        return False
    if node.func.attr == "succeed":
        return True
    return node.func.attr == "release" and "limiter" in _name(node.func.value)


def _sites(source: str) -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for function in ast.walk(ast.parse(source)):
        if not isinstance(function, ast.AsyncFunctionDef):
            continue
        calls = [n for n in ast.walk(function) if isinstance(n, ast.Call)]
        wrapped = {
            id(argument)
            for call in calls
            if _name(call.func) == "give_back_after_commit"
            for argument in call.args
        }
        gives = sorted((c for c in calls if _gives_back(c)), key=lambda c: c.lineno)
        if gives:
            found[function.name] = [AFTER if id(c) in wrapped else BEFORE for c in gives]
    return found


def test_every_place_that_gives_a_slot_back_is_listed() -> None:
    """A new one is a decision: after the commit it needs ``give_back_after_commit``."""
    root = Path(classbeat.__file__).parent
    found = {
        (path.relative_to(root).as_posix(), function): kinds
        for path in sorted(root.rglob("*.py"))
        # Not the rate limiter: the event streams' in-memory count of open streams.
        if path != root / "jobs/events_routes.py"
        for function, kinds in _sites(path.read_text(encoding="utf-8")).items()
    }
    assert found == SITES
