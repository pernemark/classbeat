"""Errors whose text a log line may hold (#1648). Pure: no I/O.

A log line names an error by its type and place, never by its text (``log_error_policy``): a text
can quote a value. An error that tells an operator what to repair is the exception: its class is
marked with ``OperatorWords``, which takes a ``LiteralString``: words written in this code, and what
the functions below make of the few other kinds of thing a text may name. The type checker refuses
anything else, whatever its variable is called; only this module turns another text into one
(``tests/test_operator_words.py``, which also holds the list of these classes).
"""

import errno
import re
from collections.abc import Container, Mapping
from typing import Any, Final, LiteralString, cast

from pydantic import ValidationInfo

VARIABLE_NAME: Final = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,99}")
# Names, signatures, and the characters Postgres takes in the name of an operator.
OBJECT_NAME: Final = re.compile(r"[A-Za-z0-9_.,()\[\] \"+*/<>=~!@#%^&|`?-]{1,300}")


class OperatorWords(Exception):
    """The mark: ``class KekError(OperatorWords, RuntimeError)``."""

    def __init__(self, words: LiteralString) -> None:
        super().__init__(words)


def words_of(error: OperatorWords) -> LiteralString:
    """The text of a marked error, which keeps this same rule."""
    return cast(LiteralString, str(error))


def number(value: int) -> LiteralString:
    return cast(LiteralString, str(int(value)))


def field_of(info: ValidationInfo) -> LiteralString:
    """The name of the setting a check is run for."""
    return cast(LiteralString, info.field_name or "a setting")


def known_name(name: str, names: Container[str], otherwise: LiteralString) -> LiteralString:
    """``name`` if it is one of this code's ``names``."""
    return cast(LiteralString, name) if name in names else otherwise


def variable_name(name: str) -> LiteralString:
    """The name of an environment variable, of the shape such names have."""
    return cast(LiteralString, name) if VARIABLE_NAME.fullmatch(name) else "a variable"


def database_object(name: str) -> LiteralString:
    """What the queue check calls a function, trigger or rule of the database's own catalogue."""
    return cast(LiteralString, name) if OBJECT_NAME.fullmatch(name) else "an object"


def error_type(error: BaseException) -> LiteralString:
    return cast(LiteralString, type(error).__name__)


def system_error(error: OSError) -> LiteralString:
    """An operating system error's name, such as ``EACCES``."""
    return cast(LiteralString, errno.errorcode.get(error.errno or 0, "unknown error"))


def broken_rule(refusal: Mapping[str, Any]) -> LiteralString:
    """The rule of one of pydantic's refusals: its name, or for a setting that takes only listed
    values that list, which is the code's own. Neither is the value that was given."""
    if refusal["type"] == "literal_error":
        return cast(LiteralString, f"must be {refusal['ctx']['expected']}")
    return cast(LiteralString, f"is not valid ({refusal['type']})")


class SettingRefused(OperatorWords, ValueError):
    """A setting's value breaks a rule; the text names the setting and the rule."""


class SettingsRefused(OperatorWords, ValueError):
    """The settings cannot be used: every refusal, one after the other (``settings_start``)."""


class SecretFileUnreadable(OperatorWords, PermissionError):
    """A secret file that must be read cannot be; the text names the file."""


class SecretFileNotText(OperatorWords, ValueError):
    """A secret file is not UTF-8; the text names the file, never a byte of it."""


class AppSecretMissing(OperatorWords, RuntimeError):
    """Web has no ``app_secret_key`` file."""
