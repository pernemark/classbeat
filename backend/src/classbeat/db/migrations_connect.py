"""The owner role's connection for the migrations (#1672).

What the driver says of a connection it cannot make quotes parts of the database URL, and the
migrations print an error with its text. So the failure is told here, in fixed words: the setting,
the error's type and which of the known reasons it was."""

from contextlib import suppress
from typing import Final, LiteralString

from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine
from sqlalchemy.pool import NullPool

from classbeat.config import Settings
from classbeat.db.engine import create_migrations_engine
from classbeat.operator_words import OperatorWords, error_type

SETTING: Final = "CLASSBEAT_MIGRATIONS_DATABASE_URL"
PASSWORD_FILE: Final = "database_owner_password"  # noqa: S105 - a file's name
OTHER_REASON: Final = "the database does not run, or refused for another reason"
NO_ENGINE: Final = "the URL has a part that is not understood"
TLS: Final = "TLS with the database failed: its settings in the URL, or a certificate"
# What the driver's text says (in lower case), and what it means. The first that fits is told.
REASONS: Final[tuple[tuple[str, LiteralString], ...]] = (
    ("failed to resolve host", "the host in the URL is not found"),
    ("timeout expired", "no answer in time from the host in the URL"),
    ("connection refused", "nothing listens at the host and port in the URL"),
    ("invalid connection option", "the URL has an option the driver does not know"),
    ("password authentication failed", "the role or its password is not accepted"),
    ("no password supplied", "no password was given"),
    ("is not permitted to log in", "the role may not log in"),
    ("no pg_hba.conf entry", "the database does not take this role from this address"),
    ("sslmode", TLS),
    ("ssl error", TLS),
    ("support ssl", TLS),
    ("certificate file", TLS),
    ("server certificate", TLS),
)
MISSING: Final[tuple[tuple[str, LiteralString], ...]] = (
    ("role ", "the role in the URL does not exist"),
    ("database ", "the database in the URL does not exist"),
)


class MigrationsNotConnected(OperatorWords, RuntimeError):
    """The migrations have no database; the text names the setting, never a part of its value."""


def reason_of(error: Exception) -> LiteralString:
    """Which known reason ``error`` is, read from the driver's text, which is told nowhere."""
    text = str(error.orig if isinstance(error, DBAPIError) else error).lower()
    known = REASONS + MISSING if "does not exist" in text else REASONS
    for part, reason in known:
        if part in text:
            return reason
    return OTHER_REASON


async def connect_as_owner(settings: Settings) -> AsyncConnection:
    """An open connection of the owner role, for Alembic only. The caller closes it, and disposes
    its engine."""
    engine: AsyncEngine | None = None
    try:
        engine = create_migrations_engine(settings, poolclass=NullPool)
        return await engine.connect()
    except Exception as error:
        kind = error_type(error)
        reason = reason_of(error)
        if engine is None:
            reason = NO_ENGINE
    if engine is not None:
        with suppress(Exception):  # what it says would be printed too
            await engine.dispose()
    # Raised here, not in the handler, so that no error with a text is chained to it.
    raise MigrationsNotConnected(
        f"no connection to the database ({kind}): {reason}. Check {SETTING} and the secret file "
        f"{PASSWORD_FILE}"
    )
