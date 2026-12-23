"""Every place that can give a rate-limit slot back is listed here (#1610).

A new one is a decision: after the route's commit it is ``await give_back_after_commit(...)``;
before it, the release is awaited as it is and its 503 ``busy`` is true. What each does is tested in
``test_auth_release_after_commit.py``. ``releasescan`` counts every mention of the names, so
something else called ``release`` must be listed in ``UNRELATED``, by its whole expression.
"""

import importlib
import importlib.machinery
import os
import sys
from pathlib import Path

import pytest

import classbeat
from releasescan import AFTER, BEFORE, OTHER, modules, scan, sites_in

ROOT = Path(classbeat.__file__).parent

SITES = {
    ("auth/email_revert_routes.py", "revert_email"): [AFTER],
    ("auth/mfa_routes.py", "_second_factor_endpoint"): [AFTER],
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

# (file, function, expression) -> how often. None is the rate limiter of ``auth.ratelimit``.
UNRELATED = {
    ("auth/captcha.py", "TurnstileVerifier.verify", "self._slots.release"): 1,  # a semaphore
    ("auth/passwords.py", "PasswordHasher._run", "self._slots.release"): 1,  # a semaphore
    ("billing/webhook.py", "receive", "hub.busy.release"): 1,  # the in-memory gate
    ("connections/mowl_qr.py", "_run", "waits.forget"): 1,  # a QR wait
    ("jobs/credits.py", "settle_in", "ledger.release"): 1,  # the credit ledger
    ("jobs/credits.py", "settle_one", "ledger.release"): 1,  # the credit ledger
    ("jobs/events_routes.py", "job_events.frames", "limiter.release"): 1,  # open event streams
    ("jobs/runner.py", "_release", "outcome.release"): 1,  # a job outcome's own callback
    ("preview/render_kind.py", "run", "kept.release"): 2,  # a clip file
}
LIMITER = "auth/ratelimit.py"  # the implementation: the one module that uses the writes


def test_every_place_that_gives_a_slot_back_is_listed() -> None:
    sites: dict[tuple[str, str], list[str]] = {}
    unrelated: dict[tuple[str, str, str], int] = {}
    for (path, function), found in scan(ROOT).items():
        for expression, kind in found:
            key = (path, function, expression)
            if key in UNRELATED:
                unrelated[key] = unrelated.get(key, 0) + 1
            elif path != LIMITER:
                sites.setdefault((path, function), []).append(kind)
    assert sites == SITES
    assert unrelated == UNRELATED  # no stale exemption, and none that covers a second use


HELPER = "await give_back_after_commit"


@pytest.mark.parametrize(
    ("line", "kind"),
    [
        # The two right forms, whatever stands before the dot.
        (f"{HELPER}(attempt.succeed())", AFTER),
        ("await auth.give_back_after_commit(request.app.state.limiter.release(buckets))", AFTER),
        (f"{HELPER}(limiter(request).release(buckets))", AFTER),
        ("await attempt.succeed()", BEFORE),
        ("await limiter(request).release(buckets)", BEFORE),  # the review's finding
        ("await request.app.state.limiter.release(buckets)", BEFORE),
        ("await rate_limiter.release(buckets)", BEFORE),
        ("await self._limits['x'].release(buckets)", BEFORE),
        ("await (await reserve(request, buckets)).succeed()", BEFORE),
        ("await RateLimiter.release(limiter, buckets)", BEFORE),
        ("await super().succeed()", BEFORE),
        # Everything else, which is never right for a slot.
        ("attempt.succeed()", OTHER),
        ("give_back_after_commit(attempt.succeed())", OTHER),  # never awaited
        ("await something_else(attempt.succeed())", OTHER),
        (f"{HELPER}(shield(attempt.succeed()))", OTHER),
        ("await asyncio.gather(by_ip.succeed())", OTHER),
        ("background.add_task(attempt.succeed)", OTHER),
        ("give = attempt.succeed", OTHER),
        ("give = lambda: attempt.succeed()", OTHER),
        ("await getattr(attempt, 'succeed')()", OTHER),
        ("await methodcaller('release', buckets)(limiter)", OTHER),
        ("give = import_string('classbeat.auth.ratelimit.Attempt.succeed')", OTHER),
        ("await limit_writes.limit_statement(factory, statement)", BEFORE),
        ("statement = limit_writes.give_back(digest, start)", OTHER),
        ("from classbeat.auth.limit_writes import forget as drop", OTHER),
    ],
)
def test_the_scan_sees_each_form(line: str, kind: str) -> None:
    [(_, found)] = sites_in(f"async def route():\n    {line}\n")["route"]
    assert found == kind


def test_the_scan_sees_a_release_wherever_it_stands() -> None:
    source = """
give = attempt.succeed
def helper(attempt): return attempt.succeed()
class Tool:
    async def free(self):
        async def inner(): await self.limiter.release([])
        match self.attempt:
            case Attempt(succeed=method): await method()
"""
    kinds = {name: [kind for _, kind in found] for name, found in sites_in(source).items()}
    assert kinds == {
        "": [OTHER],
        "helper": [OTHER],
        "Tool.free": [OTHER],
        "Tool.free.inner": [BEFORE],
    }


def test_the_scan_ignores_prose_and_other_names() -> None:
    source = '"""Release it. attempt.succeed() gives it back."""\nfree = x.released\nf(release=x)'
    assert sites_in(source) == {}


def test_a_new_module_anywhere_is_scanned(tmp_path: Path) -> None:
    for name in ("new.py", "deep/er/new.py", "auth/__init__.py"):  # with and without a package
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("async def route(): await limiter(request).release([])\n")
    assert {path for path, _ in scan(tmp_path)} == {"new.py", "deep/er/new.py", "auth/__init__.py"}


def test_the_scanned_files_are_all_the_code_there_is() -> None:
    """Counted another way: every importable file under the package (compiled ones cannot be read,
    so there may be none), links followed, and every module the running app has loaded."""
    suffixes = tuple(importlib.machinery.all_suffixes())
    importable = {
        Path(folder, name).resolve()
        for folder, _, names in os.walk(ROOT, followlinks=True)
        for name in names
        if name.endswith(suffixes) and Path(folder).name != "__pycache__"
    }
    scanned = {path.resolve() for path in modules(ROOT)}
    assert scanned == importable

    importlib.import_module("classbeat.web")
    files = [
        getattr(module, "__file__", None)
        for name, module in list(sys.modules.items())
        if name.split(".")[0] == "classbeat"
    ]
    loaded = {Path(file).resolve() for file in files if file is not None}
    assert len(loaded) > 100
    assert loaded <= scanned
