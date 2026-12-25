"""Reading secret files: the secrets directory, the file reader and the two settings sources.

The mechanism only. Which fields are secrets, which of them are optional and which are read
byte for byte stay in ``classbeat.config`` next to ``Settings`` (the admin role's password is named
in no other module, ``tests/test_maint_privileges.py``), and are passed in. Re-exported from
``classbeat.config``, so callers keep importing them from there.
"""

import logging
import os
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any, LiteralString

from pydantic import SecretStr
from pydantic.fields import FieldInfo
from pydantic_settings import BaseSettings, PydanticBaseSettingsSource

from classbeat.operator_words import (
    SecretFileNotText,
    SecretFileUnreadable,
    SettingRefused,
    number,
    system_error,
)

# Pinned to the name this logger had in ``classbeat.config``: operators' log filters and the
# warning test (tests/test_secret_files.py) look for it there.
logger = logging.getLogger("classbeat.config")

DEFAULT_SECRETS_DIR = "/run/secrets"
MIN_APP_SECRET_BYTES = 32


def check_app_secret(value: SecretStr | None) -> SecretStr | None:
    """The validator of ``app_secret_key``."""
    if value is not None and len(value.get_secret_value().encode()) < MIN_APP_SECRET_BYTES:
        raise SettingRefused(
            f"app_secret_key must be at least {number(MIN_APP_SECRET_BYTES)} bytes long"
        )
    return value


def secrets_dir() -> Path:
    """Where secret files live: ``CLASSBEAT_SECRETS_DIR``, default ``/run/secrets``."""
    return Path(os.environ.get("CLASSBEAT_SECRETS_DIR") or DEFAULT_SECRETS_DIR)


def read_files(
    directory: Path,
    names: tuple[LiteralString, ...],
    *,
    optional: frozenset[str],
    byte_exact: frozenset[str],
) -> dict[str, str]:
    """Read ``<directory>/<name>`` for each name; missing files and directories are skipped.

    A file of a name in ``optional`` that cannot be read (its mode or group, #511) counts as not
    set, and one warning names the field, never the path's content; any other unreadable file
    raises. A file holding only whitespace counts as empty, except the names in ``byte_exact``
    (``classbeat.config.read_secret_files`` passes the three database passwords, which
    ``10-roles.sql`` and ``31-maint-password.psql`` read byte for byte the same way).
    """
    if not directory.is_dir():
        return {}
    found = {
        name: _read(directory / name, name, optional=name in optional, exact=name in byte_exact)
        for name in names
    }
    return {name: text for name, text in found.items() if text is not None}


def _read(path: Path, name: LiteralString, *, optional: bool, exact: bool) -> str | None:
    """The secret of the field ``name`` in the file ``path``; ``None`` when it is not set. What
    is told of a file is its field, never its path, which a variable can hold."""
    if not path.is_file():
        return None
    try:
        raw = path.read_bytes()
    except OSError as error:
        if not optional:
            raise SecretFileUnreadable(
                f"the secret file {name} cannot be read ({system_error(error)})"
            ) from None
        logger.warning("secret file %s is not readable; treated as not set", name)
        return None
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:  # its text quotes a byte of the file, and it holds them all
        raise SecretFileNotText(f"the secret file {name} is not UTF-8 text") from None
    # Only the trailing newline an editor or `echo` adds; spaces may be part of a secret.
    text = text.removesuffix("\n").removesuffix("\r")
    if not exact and not text.strip():
        return ""  # a blank file is the empty placeholder: that secret is off
    return text


def with_file_variables(
    values: dict[str, str], variables: Mapping[LiteralString, str], optional: frozenset[str]
) -> dict[str, str]:
    """``values`` where each field of ``variables`` whose variable is set (a path, never the
    secret) comes from that file instead, by the rules of ``read_files``: missing is not set,
    an unreadable file of an ``optional`` field is not set with a warning. The variable names the
    file only; the secret itself is never read from the environment."""
    result = dict(values)
    for field, variable in variables.items():
        named = os.environ.get(variable)
        if not named:
            continue
        result.pop(field, None)
        text = _read(Path(named), field, optional=field in optional, exact=False)
        if text is not None:
            result[field] = text
    return result


class SecretFilesSettingsSource(PydanticBaseSettingsSource):
    """Secrets come only from files, named after the field without the env prefix.

    ``/run/secrets/database_password`` sets ``database_password``. pydantic-settings' own
    secrets source would look for ``classbeat_database_password`` because of ``env_prefix``.
    ``read`` reads the files on each call (so the directory is looked up when settings load).
    """

    def __init__(
        self, settings_cls: type[BaseSettings], read: Callable[[], dict[str, str]]
    ) -> None:
        super().__init__(settings_cls)
        self._read = read

    def get_field_value(self, field: FieldInfo, field_name: str) -> tuple[Any, str, bool]:
        return None, field_name, False  # unused: __call__ reads the files directly

    def __call__(self) -> dict[str, Any]:
        return dict(self._read())


class WithoutSecretsSource(PydanticBaseSettingsSource):
    """Wraps the environment source and drops the secret fields: env vars never set secrets."""

    def __init__(self, inner: PydanticBaseSettingsSource, secret_fields: tuple[str, ...]) -> None:
        super().__init__(inner.settings_cls)
        self._inner = inner
        self._secret_fields = secret_fields

    def get_field_value(self, field: FieldInfo, field_name: str) -> tuple[Any, str, bool]:
        return self._inner.get_field_value(field, field_name)

    def __call__(self) -> dict[str, Any]:
        return {k: v for k, v in self._inner().items() if k not in self._secret_fields}
