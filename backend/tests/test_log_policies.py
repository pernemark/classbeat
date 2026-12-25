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

import log_scan
from classbeat.log import JsonFormatter, configure_logging
from classbeat.log_error_policy import MAX_ERRORS, MAX_PLACES, error_chain, error_trace
from classbeat.log_path_policy import method_word, path_only, request_fields
from classbeat.operator_words import SettingRefused
from log_scan import log_calls
from log_scan_names import CALLS, OF_ANYTHING, PAIRS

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


def own_line(message: object, *args: object) -> str:
    record = logging.LogRecord("classbeat.x", logging.ERROR, "a.py", 1, message, args, None)
    return str(json.loads(written(record))["message"])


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


def test_a_value_is_written_by_its_kind() -> None:
    """Errors inside a collection too; what is no plain value is its type."""

    class Holder:
        def __repr__(self) -> str:
            return MARK

    error = RuntimeError(MARK)
    given = (error, [error], {"a": (error,)}, {error}, Holder(), [Holder()], MARK.encode())
    for value in given:
        line = own_line("got %s", value)
        assert MARK not in line, line
        assert "RuntimeError" in line or "<" in line
        assert MARK not in own_line(value)
    assert own_line("%s %d %.1f %s", "word", 3, 0.5, None) == "word 3 0.5 None"
    assert own_line("%(a)s", {"a": [error]}) == "['RuntimeError']"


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


def test_our_own_lines_are_given_nothing_that_holds_a_text() -> None:
    seen = 0
    for path in SRC.rglob("*.py"):
        calls, refused = log_calls(ast.parse(path.read_text("utf-8")))
        seen += calls
        assert not refused, (
            f"{path}: {refused}. List the value in backend/tests/log_scan_names.py "
            "if it is a kind, a state, an id or a number, or log another one."
        )
    assert seen > 180


@pytest.mark.parametrize("entry", sorted(PAIRS | CALLS | OF_ANYTHING))
def test_the_lists_hold_only_what_a_log_call_of_today_uses(
    entry: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in ("PAIRS", "CALLS", "OF_ANYTHING"):
        monkeypatch.setattr(log_scan, name, getattr(log_scan, name) - {entry})
    sources = (path.read_text("utf-8") for path in SRC.rglob("*.py"))
    assert any(
        log_calls(ast.parse(source))[1] for source in sources if entry in source.replace('"', "'")
    ), f"no log call needs {entry}: take it off the list"


def test_a_value_is_listed_with_the_object_it_is_read_from() -> None:
    assert all("." in pair or "[" in pair for pair in PAIRS)


# How an error's text, or a request, can be written in the code, each inside ``except ... as exc``.
SPELLINGS = (
    'logger.error("failed: %s", str(exc))',
    'logger.error("failed: %s", repr(exc))',
    'logger.error("failed: %s", ascii(exc))',
    'logger.error("failed: %s", format(exc))',
    'logger.error("failed: %r" % exc)',
    'logger.error("failed: " + str(exc))',
    'logger.error("failed: {}".format(exc))',
    'logger.error(f"failed: {exc}")',
    'logger.error(f"failed: {exc!r}")',
    'logger.error("failed: %s", f"{exc}")',
    'logger.error("failed: %s", exc.args)',
    'logger.error("failed: %s", exc.args[0])',
    'logger.error("failed: %s", exc.strerror)',
    'logger.error("failed: %s", exc.detail)',
    'logger.error("failed: %s", exc.__str__())',
    'logger.error("failed: %s", [exc])',
    'logger.error("failed: %s", (exc, 1))',
    'logger.error("failed: %s", [str(e) for e in exc.exceptions])',
    'logger.error("failed: %s", "; ".join(map(str, [exc])))',
    'logger.error("failed: %s", exc or str(exc))',
    'logger.error("failed", extra={"why": str(exc)})',
    'logger.error("failed", extra={"why": f"it said {exc}"})',
    'logger.error("failed", extra={**{"why": str(exc)}})',
    'logger.error("failed", extra=dict(why=str(exc)))',
    'logger.log(40, "failed: %s", str(exc))',
    'logger.warn("failed: %s", str(exc))',
    'logger.fatal("failed: %s", str(exc))',
    'self.log.error("failed: %s", str(exc))',
    'logging.getLogger("classbeat.x").error("failed: %s", str(exc))',
    'logger.error("failed: %s", traceback.format_exc())',
    'text = str(exc)\n    logger.error("failed: %s", text)',
    'text = f"it said {exc}"\n    line = text\n    logger.error(line)',
    'text = ", ".join([str(exc)])\n    logger.error("failed: %s", text)',
    'text = traceback.format_exc()\n    logger.error("failed: %s", text)',
    'texts = []\n    texts.append(str(exc))\n    logger.error("failed: %s", texts)',
    'extra = {"why": str(exc)}\n    logger.error("failed", extra=extra)',
    'other = exc\n    logger.error("failed: %s", str(other))',
    'other = exc\n    text = f"{other}"\n    logger.error("failed: %s", text)',
    'logger.info("got %s", request.url)',
    'logger.info("got %s", request.headers)',
    'logger.info("got", extra={"path": place})',
    # What is read from an error, directly and through a name.
    *(
        line
        for read in (
            "str(exc.orig)",
            "exc.detail",
            "getattr(exc, 'detail', None)",
            "vars(exc)",
            "exc.response.text",
            "exc.response.json()['error']",
            "exc.__str__()",
            "exc.json()",
            "exc.args[0]",
            "exc.exceptions[0].args",
            "traceback.format_exception_only(exc)",
            "''.join(format_exception_only(exc))",
            "str(sys.exc_info()[1])",
            "'%s' % (sys.exc_info(),)",
            "shorten(str(exc))",
            "exc.reason.strip()",
            "exc.response.text if exc.response else None",
            "[e.args for e in exc.exceptions]",
        )
        for line in (
            f'logger.error("failed: %s", {read})',
            f'text = {read}\n    logger.error("failed: %s", text)',
            f'self.last["why"] = {read}\n    logger.error("failed", extra={{"why": self.last}})',
        )
    ),
    "buf = io.StringIO()\n    traceback.print_exc(file=buf)\n    logger.error(buf.getvalue())",
    "buf = io.StringIO()\n    traceback.print_exc(None, buf)\n    t = buf.getvalue()\n"
    '    logger.error("%s", t)',
    'found = sys.exc_info()\n    text = str(found[1])\n    logger.error("failed: %s", text)',
    'self.why = str(exc)\n    logger.error("failed: %s", self.why)',
    'with response.stream as text:\n      logger.error("failed: %s", text)',
    # What is read from a request, directly, through a name and where it is only looked at.
    *(
        line
        for read in (
            "request.url",
            "request.url.path",
            "request.headers",
            "request.headers.get('x')",
            "request.cookies['x']",
            "request.query_params",
            'scope["path"]',
            'scope.get("path")',
            'getattr(request, "url")',
            'scope["raw_path"]',
            'scope["query_string"]',
            'scope["headers"]',
            'scope["headers"][0]',
        )
        for line in (
            f'logger.info("got %s", {read})',
            f'logger.info("got", extra={{"where": {read}}})',
            f'logger.info("got %s", names[{read}])',
            f'logger.info("got %d", len({read}))',
            f'logger.info("got", exc_info={read})',
            f'logger.info("got %s", "a" if {read} else "b")',
            f'logger.info("got %s", type({read}).__name__)',
            f'part = {read}\n    logger.info("got %s", part)',
        )
    ),
    # What is read of anything else, or of an error, and is not listed with that object.
    *(
        line
        for read in (
            "invite.code",
            "flow.state",
            "user.name",
            "x.why",
            "exc.why",
            "exc.category",
            "answer.status_code",
            "self.kind.name",
            "getattr(invite, 'code')",
            "settings.MODEL_KEY",
            "answer.__name__",
            "load().__name__",
            "answer['rounds']",
            "answer.get('rounds')",
            "str(invite.id)",
            "str(answer.session_id)",
        )
        for line in (
            f'logger.info("got %s", {read})',
            f'logger.info("got", extra={{"what": {read}}})',
            f'part = {read}\n    logger.info("got %s", part)',
        )
    ),
    'logger.info("got %s", answer.body)',
    'logger.info("got %s", answer["body"])',
    'text = answer.body\n    logger.info("got %s", text)',
)


@pytest.mark.parametrize("line", SPELLINGS)
def test_the_scan_refuses_every_way_of_writing_an_errors_text(line: str) -> None:
    source = f"def f(self):\n  try:\n    g()\n  except Exception as exc:\n    {line}\n"
    assert log_calls(ast.parse(source))[1]


def test_the_scan_knows_an_error_that_was_not_caught_here() -> None:
    for start in ("def f(problem: ValueError):", "def f(task):\n  problem = task.exception()"):
        source = f'{start}\n  text = str(problem)\n  logger.error("failed: %s", text)\n'
        assert log_calls(ast.parse(source))[1], start


@pytest.mark.parametrize(
    "line",
    [
        'logger.error("failed: %s", exc)',
        'logger.error("failed: %s", type(exc).__name__, exc_info=exc)',
        'logger.exception("failed %d of %d", count, len(rows))',
        'logger.error("failed", extra={"job_id": str(run.lease.job_id), "error": exc})',
        'logger.error("failed: %s", failure.category)',
        'failure = exc\n    logger.error("failed: %s", failure.category)',
        'raised = exc\n    logger.error("failed: %s", raised)',
        'cause = exc.__cause__ or exc\n    logger.error("failed: %s", cause, exc_info=cause)',
        'status = exc.status_code\n    logger.error("failed: %s", status)',
        'kind = classify(exc)\n    logger.error("failed: %s", kind)',
        'logger.error("got %s", response.status_code, extra=request_fields(request.scope))',
    ],
)
def test_the_scan_takes_an_error_itself_its_type_and_fixed_words(line: str) -> None:
    source = f"def f(self):\n  try:\n    g()\n  except Exception as exc:\n    {line}\n"
    assert log_calls(ast.parse(source)) == (1, [])


def test_the_error_hook_is_not_a_test_leftover() -> None:
    """Only the entry points take over what Python prints; importing the modules does not."""
    assert sys.excepthook is sys.__excepthook__
