"""The settings as a process reads them at its start (#1648).

``load_settings`` is ``Settings()`` for the entry points: a refusal names each setting or secret
file and its rule, and nothing of its value. pydantic's own report is not used, because the text
of an error a library raised inside a check can quote the value.
"""

from typing import Any, LiteralString

from pydantic import ValidationError

from classbeat.config import SECRET_FILE_FIELDS, Settings
from classbeat.operator_words import (
    OperatorWords,
    SettingsRefused,
    broken_rule,
    known_name,
    words_of,
)


def load_settings() -> Settings:
    try:
        return Settings()
    except ValidationError as refused:
        words = refusal_words(refused)
    raise SettingsRefused(words)  # outside the block: the report is not even its context


def refusal_words(refused: ValidationError) -> LiteralString:
    """Every refused setting, in the order pydantic checked them."""
    errors = refused.errors(include_url=False, include_input=False)
    return "the settings are refused: " + "; ".join(_words(dict(error)) for error in errors)


def _words(error: dict[str, Any]) -> LiteralString:
    context = error.get("ctx") or {}
    cause = context.get("error")
    # ``loc`` is empty for a check that combines settings: its own text names them.
    name = _name(str(error["loc"][0])) if error["loc"] else ""
    if isinstance(cause, OperatorWords):  # its text names the setting too, but not every one does
        return f"{name}: {words_of(cause)}" if name else words_of(cause)
    return f"{name or 'a combination of settings'} {broken_rule(error)}"


def _name(field: str) -> LiteralString:
    name = known_name(field, Settings.model_fields, "")
    if not name:
        return "a setting"
    if field in SECRET_FILE_FIELDS:
        return f"the secret file {name}"
    return f"CLASSBEAT_{name.upper()}"
