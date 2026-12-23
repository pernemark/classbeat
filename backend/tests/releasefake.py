"""Giving a rate-limit slot back fails while taking one works (#1608, #1610)."""

from collections.abc import Callable
from typing import Any

import psycopg
import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeout
from sqlalchemy.sql.dml import Insert

from classbeat.auth import limit_writes

PLANTED = "planted@example.com"  # in every error's text: must never reach a log or an answer


def lock_timeout() -> Exception:
    return OperationalError(f"UPDATE {PLANTED}", {}, psycopg.errors.LockNotAvailable(PLANTED))


def connection_lost() -> Exception:
    return OperationalError(f"UPDATE {PLANTED}", {}, psycopg.OperationalError(PLANTED))


def no_connection() -> Exception:
    return PoolTimeout(PLANTED)


FAILURES = {"lock": lock_timeout, "lost": connection_lost, "pool": no_connection}


class StuckRelease:
    """``stick()``, then every slot given back fails until ``free()``; ``tries`` counts them, so a
    test can show that the failure was really met."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.tries = 0
        self._monkeypatch = monkeypatch
        self._original = limit_writes.system_statement

    def stick(self, failure: Callable[[], Exception] = lock_timeout) -> None:
        async def statement(factory: Any, write: Any) -> Any:
            if isinstance(write, Insert):
                return await self._original(factory, write)
            self.tries += 1
            raise failure()

        self._monkeypatch.setattr(limit_writes, "system_statement", statement)

    def free(self) -> None:
        self._monkeypatch.setattr(limit_writes, "system_statement", self._original)


@pytest.fixture
def stuck_release(monkeypatch: pytest.MonkeyPatch) -> StuckRelease:
    return StuckRelease(monkeypatch)
