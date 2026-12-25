"""Which log lines are written as they are (#1648). Pure: no I/O.

classbeat's own lines (the ``classbeat`` loggers) are written so that they hold no value they must
not; a value given to one is written by its kind (``plain_value``), an error by
``log_error_policy``. A library's line can quote
anything it was given (uvicorn an address, asyncio an error's text, an SDK a request), so the lines
of the server that an operator needs are known here one by one, and every other library line keeps
its level, its logger and its error but says where in the code it came from instead of its text.
"""

import logging
import sys
from collections.abc import Mapping
from datetime import date
from decimal import Decimal
from pathlib import PurePath
from typing import Any, Final
from uuid import UUID

from classbeat.log_error_policy import error_name, operator_text, short_path

OWN_LOGGER: Final = "classbeat"
AS_TEXT: Final = UUID | date | Decimal | PurePath
NOT_SHOWN: Final = "line not shown"
SERVER_LOGGER: Final = "uvicorn.error"
# The server's lines, each in fixed words or with numbers and the address it listens on.
SERVER_LINES: Final = frozenset(
    {
        "Started server process [%d]",
        "Waiting for application startup.",
        "Application startup complete.",
        "Application startup failed. Exiting.",
        "Uvicorn running on %s://%s:%d (Press CTRL+C to quit)",
        "Uvicorn running on %s://[%s]:%d (Press CTRL+C to quit)",
        "Shutting down",
        "Waiting for connections to close. (CTRL+C to force quit)",
        "Waiting for background tasks to complete. (CTRL+C to force quit)",
        "Cancel %s running task(s), timeout graceful shutdown exceeded",
        "Waiting for application shutdown.",
        "Application shutdown complete.",
        "Application shutdown failed. Exiting.",
        "Finished server process [%d]",
        "Invalid HTTP request received.",
        "Unsupported upgrade request.",
        "Exception in ASGI application",
        "Exception in 'lifespan' protocol",
        "ASGI callable returned without starting response.",
        "ASGI callable returned without completing response.",
    }
)


def is_own(name: str) -> bool:
    return name == OWN_LOGGER or name.startswith(OWN_LOGGER + ".")


def _is_server_line(record: logging.LogRecord) -> bool:
    return record.name == SERVER_LOGGER and str(record.msg).strip() in SERVER_LINES


def line_of(record: logging.LogRecord) -> str:
    """The message of ``record`` as it is written; raises when an own line's values do not fit."""
    if is_own(record.name):
        return _own_line(record)
    if isinstance(record.msg, BaseException):  # uvicorn: the port it could not open
        return error_name(record.msg)
    if _is_server_line(record):
        return record.getMessage().strip()
    place = f"{short_path(record.pathname)}:{record.lineno} in {record.funcName}"
    return f"{NOT_SHOWN}, from {place}"


def _own_line(record: logging.LogRecord) -> str:
    line = str(plain_value(record.msg))
    if isinstance(record.args, Mapping):  # logging unpacks a single dict
        return line % {key: plain_value(value) for key, value in record.args.items()}
    values = tuple(plain_value(value) for value in record.args or ())
    return line % values if values else line


def plain_value(value: Any) -> Any:
    """``value`` as a line may be given it: text, a number, an id, a time or a path as it is, an
    error by ``operator_text``, a collection with each of its values by this same rule, and
    anything else, whose own text is not known here, by its type."""
    if isinstance(value, BaseException):
        return operator_text(value)
    if value is None or isinstance(value, str | int | float | AS_TEXT):
        return value
    if isinstance(value, Mapping):
        return {plain_value(k): plain_value(v) for k, v in value.items()}  # pyright: ignore[reportUnknownVariableType]
    if isinstance(value, list | tuple | set | frozenset):
        return [plain_value(v) for v in value]  # pyright: ignore[reportUnknownVariableType]
    return f"<{type(value).__name__}>"


def error_of(record: logging.LogRecord) -> BaseException | None:
    """The error of ``record``: its own, or for a library's line that is not shown the one being
    handled (a library may log an error as text only)."""
    if record.exc_info:
        return record.exc_info[1]
    known = is_own(record.name) or _is_server_line(record)
    if not known and record.levelno >= logging.WARNING:
        return sys.exc_info()[1]
    return None
