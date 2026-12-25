"""The database URL rules of ``classbeat.config`` (moved out of it, #1077). Pure: no I/O.

``classbeat.config.Settings`` validates its three database URLs with ``check_database_url`` and
puts a password file's value into a URL with ``with_password``. Re-exported from
``classbeat.config``, so callers keep importing ``DATABASE_DRIVER`` from there.
"""

from typing import Final, LiteralString

from pydantic import SecretStr
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError

from classbeat.operator_words import SettingRefused

DATABASE_DRIVER: Final = "postgresql+psycopg"


def check_database_url(value: SecretStr | None, field_name: LiteralString) -> SecretStr | None:
    """``value`` if it is a ``postgresql+psycopg://`` URL; the message names the field only."""
    if value is None:
        return None
    try:
        url = make_url(value.get_secret_value())
    except (ArgumentError, ValueError):
        # A port that is no number is a ValueError, whose text quotes that part of the URL.
        raise SettingRefused(f"{field_name} is not a valid database URL") from None
    if url.drivername != DATABASE_DRIVER:
        raise SettingRefused(f"{field_name} must use the {DATABASE_DRIVER}:// scheme")
    if any("@" in part for part in (url.host or "", url.database or "")):
        # What stands before the last @ is then a part of the password, and the driver would name
        # it as the host or the database.
        raise SettingRefused(
            f"{field_name} has an @ in its host or database name: write an @ in the password as %40"
        )
    return value


def with_password(url: SecretStr, password: SecretStr | None) -> URL:
    """``url`` with ``password`` substituted when it is set."""
    result = make_url(url.get_secret_value())
    if password is not None:
        result = result.set(password=password.get_secret_value())
    return result
