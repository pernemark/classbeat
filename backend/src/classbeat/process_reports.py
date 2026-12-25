"""What Python itself would print while a process of classbeat runs, as log lines (#1648).

Python writes an error that ends the process, a thread or a clean-up, and a warning, to standard
error with its text, which can quote a value. Here each is a log line with the error's type, its
causes and its places (``log_error_policy``). Only the entry points call ``take_process_reports``:
these are settings of the whole process.
"""

import logging
import sys
import threading
import warnings
from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from types import TracebackType
from typing import Any, TextIO

from classbeat.log import configure_logging
from classbeat.log_error_policy import short_path

logger = logging.getLogger("classbeat.process")


def _ended(
    _type: type[BaseException], error: BaseException, _traceback: TracebackType | None
) -> None:
    logger.critical("the process ended with an error", exc_info=error)


def _thread_ended(ended: threading.ExceptHookArgs) -> None:
    if ended.exc_value is not None:
        logger.error("a thread ended with an error", exc_info=ended.exc_value)


def _not_caught(report: "sys.UnraisableHookArgs") -> None:
    logger.error("an error that nothing could catch", exc_info=report.exc_value)


def _warned(
    message: Warning | str,
    category: type[Warning],
    filename: str,
    lineno: int,
    file: TextIO | None = None,
    line: str | None = None,
) -> None:
    logger.warning("%s at %s:%d", category.__name__, short_path(filename), lineno)


def take_process_reports() -> None:
    """First thing in an entry point: the settings, which say the log level, are read after it.
    Until then lines go to standard error (a command's standard output can be a key file)."""
    configure_logging(stream=sys.stderr)
    sys.excepthook = _ended
    threading.excepthook = _thread_ended
    sys.unraisablehook = _not_caught
    warnings.showwarning = _warned


type Lifespan = Callable[[Any], AbstractAsyncContextManager[Any]]


def reported_lifespan(lifespan: Lifespan) -> Lifespan:
    """``lifespan``, with an error at the app's start or end logged here: the server is handed it
    as one text, which is not written (``log_line_policy``)."""

    @asynccontextmanager
    async def reported(app: Any) -> AsyncIterator[Any]:
        try:
            async with lifespan(app) as state:
                yield state
        except Exception as error:
            logger.critical("the app could not start or stop", exc_info=error)
            raise

    return reported
