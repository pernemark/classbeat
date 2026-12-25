"""The settings as a process reads them at its start (#1648).

``load_settings`` is ``Settings()`` for the entry points: a refusal names each setting or secret
file and its rule, and nothing of its value. pydantic's own report is not used, because the text
of an error a library raised inside a check can quote the value.
"""

from typing import Any

from pydantic import ValidationError

from classbeat.config import SECRET_FILE_FIELDS, Settings
from classbeat.operator_words import OperatorWords, SettingsRefused


def load_settings() -> Settings:
    try:
        return Settings()
    except ValidationError as refused:
        words = refusal_words(refused)
    raise SettingsRefused(words)  # outside the block: the report is not even its context


def refusal_words(refused: ValidationError) -> str:
    """Every refused setting, in the order pydantic checked them."""
    errors = refused.errors(include_url=False, include_input=False)
    return "the settings are refused: " + "; ".join(_words(dict(error)) for error in errors)


def _words(error: dict[str, Any]) -> str:
    context = error.get("ctx") or {}
    cause = context.get("error")
    # ``loc`` is empty for a check that combines settings: its own text names them.
    name = _name(str(error["loc"][0])) if error["loc"] else ""
    if isinstance(cause, OperatorWords):  # its text names the setting too, but not every one does
        return f"{name}: {cause}" if name else str(cause)
    if error["type"] == "literal_error":  # the values the code lists, not the one it was given
        return f"{name} must be {context.get('expected')}"
    return f"{name or 'a combination of settings'} is not valid ({error['type']})"


def _name(field: str) -> str:
    if field not in Settings.model_fields:
        return "a setting"
    if field in SECRET_FILE_FIELDS:
        return f"the secret file {field}"
    return f"CLASSBEAT_{field.upper()}"
