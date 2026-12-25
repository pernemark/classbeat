"""An error as a log line may hold it (#1648). Pure: no I/O.

``error_chain`` names the error's type and those of its causes; ``error_trace`` adds the places in
the code. Neither holds an error's text, which can quote a value (a setting, a row, a request, an
upstream's address), with three exceptions that cannot: a database error's SQLSTATE, an operating
system error's name (``ECONNREFUSED``) and the text of an ``OperatorWords`` error.
"""

import errno
from pathlib import PurePath
from types import TracebackType
from typing import Final

from sqlalchemy.exc import DBAPIError

from classbeat.operator_words import OperatorWords

MAX_ERRORS: Final = 10
MAX_PLACES: Final = 15  # of each error, the innermost
MAX_WORDS: Final = 1000


def describe_database_error(error: DBAPIError) -> str:
    """``IntegrityError (SQLSTATE 23505)``: never the message, statement or parameters."""
    state = getattr(error.orig, "sqlstate", None) or "unknown"
    return f"{type(error).__name__} (SQLSTATE {state})"


def find_database_error(error: BaseException | None) -> DBAPIError | None:
    """The first ``DBAPIError`` in ``error``'s ``__cause__``/``__context__`` chain or among the
    members of an ``ExceptionGroup`` (Starlette re-raises an error after the response started as
    a ``RuntimeError`` from the original)."""
    seen: set[int] = set()
    pending: list[BaseException | None] = [error]
    while pending:
        current = pending.pop()
        if current is None or id(current) in seen:
            continue
        seen.add(id(current))
        if isinstance(current, DBAPIError):
            return current
        pending.append(current.__cause__)
        # ``raise ... from None`` (or ``from x``) sets __suppress_context__: the context was
        # hidden on purpose (ADR 0004 section 5), so it is not followed. __cause__ still is, so a
        # DBAPIError raised ``from`` keeps being found and reduced to its SQLSTATE.
        if not current.__suppress_context__:
            pending.append(current.__context__)
        if isinstance(current, BaseExceptionGroup):
            pending.extend(current.exceptions)  # pyright: ignore[reportUnknownMemberType]
    return None


def error_name(error: BaseException) -> str:
    """One error, without its causes."""
    if isinstance(error, DBAPIError):
        return describe_database_error(error)
    name = type(error).__name__
    if isinstance(error, OperatorWords):
        return f"{name}: {operator_text(error)}"
    code = errno.errorcode.get(error.errno or 0) if isinstance(error, OSError) else None
    return name if code is None else f"{name} ({code})"


def operator_text(error: BaseException) -> str:
    """The text of an ``OperatorWords`` error; of any other error, its name."""
    if not isinstance(error, OperatorWords):
        return error_name(error)
    return " ".join(str(error).split())[:MAX_WORDS]


def _chain(error: BaseException) -> list[tuple[str, BaseException]]:
    """The error and what led to it, each with its relation. A context hidden with ``from None``
    stays hidden (ADR 0004 section 5)."""
    found: list[tuple[str, BaseException]] = []
    seen: set[int] = set()
    waiting: list[tuple[str, BaseException]] = [("", error)]
    while waiting and len(found) < MAX_ERRORS:
        relation, current = waiting.pop(0)
        if id(current) in seen:
            continue
        seen.add(id(current))
        found.append((relation, current))
        if current.__cause__ is not None:
            waiting.append(("caused by ", current.__cause__))
        elif current.__context__ is not None and not current.__suppress_context__:
            waiting.append(("while handling ", current.__context__))
        if isinstance(current, BaseExceptionGroup):
            members: tuple[BaseException, ...] = current.exceptions  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
            waiting += [("holding ", member) for member in members]
    return found


def error_chain(error: BaseException) -> str:
    """``RuntimeError caused by IntegrityError (SQLSTATE 23505)``."""
    return " ".join(relation + error_name(current) for relation, current in _chain(error))


def error_trace(error: BaseException) -> list[str]:
    """Where each error of the chain was raised: file, line and function, outermost call first."""
    lines: list[str] = []
    for relation, current in _chain(error):
        lines.append(relation + type(current).__name__)
        lines += _places(current.__traceback__)
    return lines


def _places(traceback: TracebackType | None) -> list[str]:
    places: list[str] = []
    while traceback is not None:
        code = traceback.tb_frame.f_code
        places.append(f"at {short_path(code.co_filename)}:{traceback.tb_lineno} in {code.co_name}")
        traceback = traceback.tb_next
    return places[-MAX_PLACES:]


def short_path(filename: str) -> str:
    """The last two parts of a source file's path."""
    return "/".join(PurePath(filename).parts[-2:])
