"""The pure rules of what a log line may hold (#1648): ``log_path_policy``, ``log_error_policy`` and
``log_line_policy``, and the two promises of the handler. ``test_log_rule`` checks the processes."""

import ast
import io
import json
import logging
import sys
from pathlib import Path

import psycopg
import pytest
from sqlalchemy.exc import IntegrityError

from classbeat.log import JsonFormatter, configure_logging
from classbeat.log_error_policy import MAX_ERRORS, MAX_PLACES, error_chain, error_trace
from classbeat.log_path_policy import method_word, path_only, request_fields
from classbeat.operator_words import SettingRefused

SRC = Path(__file__).resolve().parents[1] / "src" / "classbeat"
MARK = "mk5d1c"


def test_every_character_outside_the_plain_set_ends_the_path() -> None:
    plain = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/._-"
    for code in (*range(0x3000), 0xD800, 0xFF03, 0xFF1F, 0x1F512):
        path = f"/reset{chr(code)}token"
        assert path_only(path) == (path if chr(code) in plain else "/reset"), hex(code)


@pytest.mark.parametrize("path", ["", "*", "reset", "http://h/x", "?x", "%2Freset"])
def test_what_is_no_path_is_a_fixed_word(path: str) -> None:
    assert path_only(path) == "other"


def test_a_method_is_a_known_word() -> None:
    assert [method_word(m) for m in ("GET", "PATCH", "get", MARK, "")] == [
        "GET",
        "PATCH",
        "other",
        "other",
        "other",
    ]


def test_a_request_is_read_from_its_scope() -> None:
    scope = {"method": "GET", "path": f"/a#{MARK}", "query_string": MARK, "headers": [(MARK, MARK)]}
    assert request_fields(scope) == {"method": "GET", "path": "/a"}
    assert request_fields({}) == {"method": "other", "path": "other"}


def chained(depth: int) -> BaseException:
    try:
        if depth:
            raise ValueError(MARK) from chained(depth - 1)
        raise KeyError(MARK)
    except (ValueError, KeyError) as error:
        return error


def test_an_error_is_its_types_and_places() -> None:
    error = chained(1)
    assert error_chain(error) == "ValueError caused by KeyError"
    trace = error_trace(error)
    assert trace[0] == "ValueError"
    assert trace[1].startswith("at tests/test_log_policies.py:")
    assert trace[1].endswith(" in chained")
    assert trace[2] == "caused by KeyError"


def test_a_database_error_keeps_its_sqlstate_and_a_system_error_its_name() -> None:
    orig = psycopg.errors.UniqueViolation(MARK)
    error = IntegrityError(MARK, {"p": MARK}, orig)
    error.__cause__ = orig
    assert error_chain(error) == "IntegrityError (SQLSTATE 23505) caused by UniqueViolation"
    assert error_chain(FileNotFoundError(2, MARK, MARK)) == "FileNotFoundError (ENOENT)"
    assert error_chain(OSError(MARK)) == "OSError"


def test_words_for_the_operator_are_written_on_one_line() -> None:
    assert error_chain(SettingRefused("a\nb\u2028c")) == "SettingRefused: a b c"


def test_the_outline_is_bounded() -> None:
    assert error_chain(chained(MAX_ERRORS * 3)).count("Error") == MAX_ERRORS

    def deep(n: int) -> None:
        if n == 0:
            raise ValueError
        deep(n - 1)

    with pytest.raises(ValueError) as caught:  # noqa: PT011 - it has no text
        deep(MAX_PLACES * 3)
    assert len(error_trace(caught.value)) == 1 + MAX_PLACES


def written(record: logging.LogRecord) -> str:
    return JsonFormatter().format(record)


@pytest.mark.parametrize(
    "name", ["uvicorn.error", "uvicorn.access", "asyncio", "root", "classbeats"]
)
def test_a_library_line_is_not_shown(name: str) -> None:
    record = logging.LogRecord(name, logging.INFO, "/x/lib/a.py", 7, f"to {MARK} %s", (MARK,), None)
    record.__dict__["url"] = MARK
    line = json.loads(written(record))
    assert line["message"] == "line not shown, from lib/a.py:7 in None"
    assert MARK not in written(record)


def test_a_known_server_line_is_known_by_its_logger_too() -> None:
    line = "Started server process [%d]"
    for name, shown in (("uvicorn.error", True), ("other", False)):
        record = logging.LogRecord(name, logging.INFO, "a.py", 1, line, (7,), None)
        assert ("Started server process [7]" in written(record)) is shown


def test_an_error_given_as_a_value_is_named() -> None:
    error = ValueError(MARK)
    for args in ((error,), ({"cause": error},)):
        text = "failed: %s" if args == (error,) else "failed: %(cause)s"
        record = logging.LogRecord("classbeat.x", logging.ERROR, "a.py", 1, text, args, None)
        assert json.loads(written(record))["message"] == "failed: ValueError"


@pytest.mark.usefixtures("restore_logging")
def test_a_line_stays_one_line_for_every_character() -> None:
    stream = io.StringIO()
    configure_logging("INFO", stream)
    every = "".join(chr(code) for code in (*range(0x20), 0x7F, 0x85, 0xA0, 0x2028, 0x2029, 0xD800))
    logging.getLogger("classbeat.x").info("a%sb", every, extra={"field": every, every: 1})
    out = stream.getvalue()
    assert len(out.splitlines()) == 1
    assert out.isascii()
    assert json.loads(out)["field"] == every


@pytest.mark.usefixtures("restore_logging")
def test_a_line_that_cannot_be_written_prints_fixed_words(
    capsys: pytest.CaptureFixture[str],
) -> None:
    class Full(io.StringIO):
        def write(self, _text: str) -> int:
            raise OSError(28, MARK)

    log = logging.getLogger("classbeat.x")
    configure_logging("INFO", Full())
    try:
        raise RuntimeError(MARK)
    except RuntimeError:
        log.exception("failed %s", MARK)
    configure_logging("INFO", io.StringIO())
    log.info("number %d", MARK)
    log.info("too many", MARK)  # pyright: ignore[reportCallIssue]
    err = capsys.readouterr().err
    assert MARK not in err
    lines = err.splitlines()
    assert len(lines) == 3
    assert all(
        line.startswith("log line not written, from tests/test_log_policies.py:") for line in lines
    )


LOG_CALLS = {"debug", "info", "warning", "error", "exception", "critical", "log"}
# Names that hold a request's address, its headers or an error's text.
NEVER = {"url", "raw_path", "query_string", "query_params", "headers", "cookies", "format_exc"}


def test_our_own_lines_take_a_request_only_from_the_one_rule() -> None:
    seen = 0
    for path in SRC.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text("utf-8"))):
            if not (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr in LOG_CALLS
                and ast.unparse(node.func.value) in {"logger", "log", "_log", "errors", "logging"}
            ):
                continue
            seen += 1
            for part in ast.walk(node):
                if isinstance(part, ast.Attribute):
                    assert part.attr not in NEVER, f"{path}:{node.lineno}"
                if isinstance(part, ast.Constant):
                    assert part.value not in {"path", "url", "query"}, f"{path}:{node.lineno}"
    assert seen > 150


def test_the_error_hook_is_not_a_test_leftover() -> None:
    """Only the entry points take over what Python prints; importing the modules does not."""
    assert sys.excepthook is sys.__excepthook__
