"""The log rule (#1648) on the running processes: web and worker as the image starts them
(``logprocess``) are sent a marked value in every kind of request and error, and it is nowhere in
what they write. Each case also checks that its line is there, so a case that did not happen fails.
"""

import socket
import sys
from base64 import b64encode
from pathlib import Path
from typing import Any

import pytest

from logprocess import Running, started, web

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="the container runs Linux")
LEVEL = "DEBUG"  # it writes every line INFO does, and more
# What a query or a fragment can look like after a rewrite on its way, before the marked value.
SPELLINGS = (
    "?code=",
    "?",
    "%3Fcode=",
    "%3fcode%3D",
    "%253Fcode=",
    "%25253Fcode=",
    "%23token=",
    "%2523token=",
    ";token=",
    "%3Btoken=",
    "&token=",
    "%26token=",
    ",token=",
    ":",
    "=",
    "%3D",
    "+",
    "~",
    "@",
    "%20",
    "%0A",
    "%00",
    "%C2%85",
    "%E2%80%A8",
    "%EF%BC%9F",
    "%EF%BC%83",
    "%FF",
    "|",
    '"',
    "\\",
    "{",
    "$",
)
PATHS = ("/reset", "/oauth/google/callback", "/oidc/authorize", "/api/health", "/")
HEADERS = "".join(
    f"{name}: {{mark}}\r\n"
    for name in ("Cookie", "Authorization", "User-Agent", "Referer", "X-Forwarded-For", "X-Other")
)


def ask(running: Running, target: str, *, method: str = "GET", extra: str = "") -> str:
    head = f"{method} {target} HTTP/1.1\r\nHost: h/{{mark}}?{{mark}}\r\n{HEADERS}{extra}"
    if "Connection:" not in extra:
        head += "Connection: close\r\n"
    return running.send((head + "\r\n").replace("{mark}", running.mark))


def access(running: Running, path: str) -> list[dict[str, object]]:
    return [
        line
        for line in running.lines()
        if line.get("logger") == "classbeat.access" and line["path"] == path
    ]


def test_a_request_is_named_by_its_path_alone(tmp_path: Path) -> None:
    with web(tmp_path, CLASSBEAT_LOG_LEVEL=LEVEL) as running:
        for path in PATHS:
            for spelling in SPELLINGS:
                assert ask(running, f"{path}{spelling}{{mark}}").startswith("HTTP/1.1 ")
        ask(running, "/head?{mark}", method="HEAD")
        ask(running, "/post%3F{mark}", method="POST")
        ask(running, "/put%3F{mark}", method="PUT")
        ask(running, "http://u:{mark}@h/absolute?{mark}")
        ask(running, "*", method="OPTIONS")
        ask(running, "/last")
        running.wait_until(lambda: bool(access(running, "/last")), "the last request")
        for path in PATHS:
            assert len(access(running, path)) >= len(SPELLINGS) - 1, path  # not every one is valid
        for path in ("/head", "/post", "/put", "/absolute"):
            assert len(access(running, path)) == 1, path
        assert running.stop() in (0, -15)
        running.assert_clean()


def test_a_refused_body_is_named_by_its_path_alone(tmp_path: Path) -> None:
    # One line per address and ten seconds, so each spelling has its own address.
    with web(tmp_path, CLASSBEAT_LOG_LEVEL=LEVEL, CLASSBEAT_TRUSTED_PROXIES="127.0.0.1") as running:
        sent = ("?t=", "%3Ft=", "%23token=", "%2523token=", ";t=", "%0A", "%E2%80%A8")
        for number, spelling in enumerate(sent):
            for kind, body in (("Content-Length: 99999", ""), ("Transfer-Encoding: chunked", "x")):
                ip = f"X-Forwarded-For: 198.51.{number}.{len(body)}"
                rest = f"\r\n11000\r\n{'x' * 0x11000}\r\n0\r\n\r\n" if body else "\r\n"
                head = f"POST /api/jobs{spelling}{running.mark} HTTP/1.1\r\nHost: h\r\n{ip}\r\n"
                assert " 413 " in running.send(f"{head}{kind}\r\n{rest}") + " "
        refused = [e for e in running.lines() if e["message"] == "request body refused"]
        assert [(e["method"], e["path"]) for e in refused] == [("POST", "/api/jobs")] * 14
        running.assert_clean()


def test_upgrade_and_malformed_requests(tmp_path: Path) -> None:
    with web(tmp_path, CLASSBEAT_LOG_LEVEL=LEVEL) as running:
        socket_headers = (
            "Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n"
            f"Sec-WebSocket-Key: {b64encode(bytes(16)).decode()}\r\n"
            "Sec-WebSocket-Protocol: {mark}\r\n"
        )
        for target in ("/api/jobs/1/events?{mark}", "/live%3F{mark}", "/live#{mark}"):
            ask(running, target, extra=socket_headers)
        ask(running, "/h2c?{mark}", extra="Connection: Upgrade\r\nUpgrade: h2c\r\n")
        ask(running, "/other?{mark}", extra="Connection: Upgrade\r\nUpgrade: {mark}\r\n")
        assert " 400 " in ask(running, "/x?{mark}", method="{mark}")
        assert " 400 " in ask(running, "/x?{mark}", extra="bad header {mark}\r\n")
        assert " 400 " in running.send(f"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n{running.mark}")
        assert " 400 " in running.send(f"\x16\x03\x01{running.mark}\r\n\r\n")
        messages = [line["message"] for line in running.lines()]
        assert messages.count("Unsupported upgrade request.") >= 4
        assert messages.count("Invalid HTTP request received.") >= 4
        assert not any("WebSocket" in message for message in messages)
        assert len(access(running, "/live")) >= 1  # answered as any other request
        running.assert_clean()


# What each failure must leave in the log: the types of the error and of its cause.
FAILURES = {
    "chain": "RuntimeError caused by KeyError",
    "group": "ExceptionGroup holding ValueError holding ConnectionRefusedError (ECONNREFUSED)",
    "pydantic": "ValidationError",
    "client": "HTTPStatusError",
    "driver": "OperationalError",
    "answer": "ResponseValidationError",
    "background": "RuntimeError caused by KeyError",
    "task": "RuntimeError caused by KeyError",
    "callback": "RuntimeError caused by KeyError",
    "thread": "RuntimeError caused by KeyError",
    "unraisable": "RuntimeError caused by KeyError",
    "library": "RuntimeError caused by KeyError",
}
QUIET = ("warning", "own", "unwritable")  # no error of their own


def test_a_failure_is_named_by_its_types_and_places(tmp_path: Path) -> None:
    with web(tmp_path, CLASSBEAT_LOG_LEVEL=LEVEL) as running:
        for kind, expected in FAILURES.items():
            before = len(running.lines())
            ask(running, f"/api/fault/{kind}?token={{mark}}")
            running.wait_until(
                lambda before=before: any("exc" in e for e in running.lines()[before:]), kind
            )
            written = [e for e in running.lines()[before:] if "exc" in e]
            assert {e["exc"] for e in written} == {expected}, kind
            assert any("at " in place for e in written for place in e["trace"]), kind
        for kind in QUIET:
            assert " 200 " in ask(running, f"/api/fault/{kind}?token={{mark}}")
        running.wait_until(lambda: running.output().count("log line not written") >= 2, "two")
        messages = [line["message"] for line in running.lines()]
        assert "own line: RuntimeError" in messages
        assert sum(m.startswith("ends: \n") for m in messages) == 1  # and lines() found it whole
        assert sum(m.startswith("UserWarning at ") for m in messages) == 1
        assert sum(m.startswith("line not shown, from ") for m in messages) >= 3
        running.assert_clean()


@pytest.mark.parametrize(
    ("setting", "value", "named"),
    [
        (
            "CLASSBEAT_DATABASE_URL",
            "postgresql+psycopg://app:p@s:{mark}@db/classbeat",
            "database_url is not a valid database URL",
        ),
        (
            "CLASSBEAT_MIGRATIONS_DATABASE_URL",
            "{mark}",
            "migrations_database_url is not a valid database URL",
        ),
        ("CLASSBEAT_SMTP_PORT", "{mark}", "CLASSBEAT_SMTP_PORT is not valid (int_parsing)"),
        ("CLASSBEAT_ENVIRONMENT", "{mark}", "must be 'dev', 'test' or 'prod'"),
        ("CLASSBEAT_LOG_LEVEL", "{mark}", "CLASSBEAT_LOG_LEVEL must be 'DEBUG'"),
        ("CLASSBEAT_PUBLIC_BASE_URL", "https://h:{mark}", "CLASSBEAT_PUBLIC_BASE_URL"),
        ("CLASSBEAT_PUBLIC_BASE_URL", "https://[{mark}", "CLASSBEAT_PUBLIC_BASE_URL"),
        ("CLASSBEAT_SPOTDOWN_URL", "http://s:{mark}", "CLASSBEAT_SPOTDOWN_URL"),
        ("CLASSBEAT_SIGNUP_MODE", "open", "signup_mode=open needs CLASSBEAT_PUBLIC_SIGNUP=true"),
    ],
)
def test_a_refused_setting_is_named_without_its_value(
    tmp_path: Path, setting: str, value: str, named: str
) -> None:
    env: dict[str, Any] = {setting: value}
    with started("web", tmp_path, **env) as running:
        assert running.ended() == 1
        (line,) = running.lines()
        assert line["message"] == "the process ended with an error"
        assert line["exc"].startswith("SettingsRefused: the settings are refused: ")
        assert named in line["exc"]
        running.assert_clean()


@pytest.mark.parametrize(
    ("process", "name"), [("web", "app_secret_key"), ("worker", "database_password")]
)
def test_a_secret_file_that_is_not_text_is_named_without_its_bytes(
    tmp_path: Path, process: str, name: str
) -> None:
    with started(process, tmp_path, files={name: b"{mark}\xff{mark}"}) as running:
        assert running.ended() == 1
        (line,) = running.lines()
        assert line["exc"] == f"SecretFileNotText: the secret file {name} is not UTF-8 text"
        assert "0xff" not in running.output()
        running.assert_clean()


def test_an_unknown_provider_name_is_not_repeated(tmp_path: Path) -> None:
    with web(
        tmp_path,
        CLASSBEAT_OAUTH_VISIBLE_PROVIDERS="google,{mark}",
        CLASSBEAT_OAUTH_GOOGLE_CLIENT_ID="id",
        files={"oauth_google_client_secret": b"s" * 20},
    ) as running:
        ask(running, "/api/auth/config")
        ask(running, "/api/auth/providers")
        running.assert_clean()


def test_an_app_that_cannot_be_made(tmp_path: Path) -> None:
    with started("web", tmp_path, FAULT="make") as running:
        assert running.ended() == 1
        (line,) = running.lines()
        assert line["exc"] == "RuntimeError caused by KeyError"
        assert any("in create_app" in place for place in line["trace"])
        running.assert_clean()


@pytest.mark.parametrize("fault", ["start", "end"])
def test_an_app_that_fails_at_its_start_or_end(tmp_path: Path, fault: str) -> None:
    with started("web", tmp_path, FAULT=fault) as running:
        if fault == "end":
            running.wait_for("Uvicorn running on")
            running.stop()
        running.ended()
        lines = running.lines()
        (failed,) = [e for e in lines if e["message"] == "the app could not start or stop"]
        assert failed["exc"] == "RuntimeError caused by KeyError"
        assert any("in lifespan" in place for place in failed["trace"])
        words = {"start": "startup", "end": "shutdown"}[fault]
        assert f"Application {words} failed. Exiting." in [e["message"] for e in lines]
        running.assert_clean()


def test_an_app_that_refuses_to_start_says_why(tmp_path: Path) -> None:
    with started("web", tmp_path, files={"connection_kek": b"{mark}"}) as running:
        assert running.ended() == 3
        (failed,) = [e for e in running.lines() if "exc" in e and e["level"] == "CRITICAL"]
        assert failed["exc"].startswith("KekError: the connection_kek secret file must hold")
        running.assert_clean()


def test_a_port_that_is_taken(tmp_path: Path) -> None:
    with socket.socket() as taken:
        taken.bind(("127.0.0.1", 0))
        taken.listen()
        with started("web", tmp_path, port=taken.getsockname()[1]) as running:
            assert running.ended() == 3
            assert "OSError (EADDRINUSE)" in [e["message"] for e in running.lines()]
            running.assert_clean()


def test_the_worker_names_its_failures_the_same_way(tmp_path: Path) -> None:
    kinds = "task,callback,thread,unraisable,library,warning,own,unwritable"
    with started("worker", tmp_path, FAULT=kinds, CLASSBEAT_LOG_LEVEL=LEVEL) as running:
        running.wait_for("worker started")
        assert running.stop() == 0
        written = [e for e in running.lines() if "exc" in e]
        assert {e["exc"] for e in written} >= {"RuntimeError caused by KeyError"}
        assert len(written) >= 5
        assert running.output().count("log line not written") >= 2
        assert running.lines()[-1]["message"] == "worker stopped"
        running.assert_clean()


def test_a_worker_that_ends_with_an_error(tmp_path: Path) -> None:
    with started("worker", tmp_path, FAULT="run") as running:
        assert running.ended() == 1
        line = running.lines()[-1]
        assert line["message"] == "the process ended with an error"
        assert line["exc"] == "RuntimeError caused by KeyError"
        assert any("in run_worker" in place for place in line["trace"])
        running.assert_clean()


def test_a_setting_the_worker_refuses(tmp_path: Path) -> None:
    url = "postgresql+psycopg://app:p@s:{mark}@db/classbeat"
    with started("worker", tmp_path, CLASSBEAT_DATABASE_URL=url) as running:
        assert running.ended() == 1
        (line,) = running.lines()
        assert "database_url is not a valid database URL" in line["exc"]
        running.assert_clean()


def test_a_worker_that_refuses_to_start_says_why(tmp_path: Path) -> None:
    with started("worker", tmp_path, CLASSBEAT_ENVIRONMENT="prod",
                 CLASSBEAT_PUBLIC_BASE_URL="https://x.test") as running:  # fmt: skip
        assert running.ended() == 2
        line = running.lines()[-1]
        assert line["message"] == "worker refused to start"
        assert line["reason"] == "model_provider fake is not allowed when environment is prod"
        running.assert_clean()
