"""Which settings are read from secret files, and by which rules (moved out of ``classbeat.config``,
#1672, which re-exports them). ``classbeat.config_secrets`` reads the files."""

from pathlib import Path
from typing import Final, LiteralString

from classbeat.config_secrets import read_files, secrets_dir, with_file_variables

# Fields read from secret files, and never from the environment.
SECRET_FILE_FIELDS: Final = (
    "database_password",
    "database_owner_password",
    "database_maint_password",
    "app_secret_key",
    "smtp_password",
    "oauth_google_client_secret",
    "oauth_github_client_secret",
    "oauth_microsoft_client_secret",
    "anthropic_api_key",
    "openai_api_key",
    "deepseek_api_key",
    "swedebeat_gateway_key",
    "spotdown_service_key",
    "turnstile_secret_key",
    "paddle_webhook_secret",
)
# Secret files the app runs without (the feature is off): an unreadable one is not set, with a
# warning naming the field (#511). Every other secret file that exists but cannot be read is fatal.
OPTIONAL_SECRET_FILE_FIELDS = frozenset(
    {
        "smtp_password",
        "oauth_google_client_secret",
        "oauth_github_client_secret",
        "oauth_microsoft_client_secret",
        "swedebeat_gateway_key",
        "spotdown_service_key",
        "turnstile_secret_key",
        "paddle_webhook_secret",
    }
)
# A secret file whose variable names another path for it (ADR 0035 section 2: the gateway key).
SECRET_FILE_VARIABLES: Final[dict[LiteralString, str]] = {
    "swedebeat_gateway_key": "CLASSBEAT_SWEDEBEAT_GATEWAY_KEY_FILE"
}
# Read by the SQL init scripts too, with the same bytes (tests/test_roles_script.py): kept exact.
BYTE_EXACT_SECRET_FIELDS = frozenset(
    {"database_password", "database_owner_password", "database_maint_password"}
)


def read_secret_files(
    directory: Path, names: tuple[LiteralString, ...], optional: frozenset[str] = frozenset()
) -> dict[str, str]:
    """``classbeat.config_secrets.read_files`` with the database passwords read byte for byte
    (``BYTE_EXACT_SECRET_FIELDS``): missing files are skipped, an unreadable one of a name in
    ``optional`` is not set (with a warning naming the field), any other unreadable one raises."""
    return read_files(directory, names, optional=optional, byte_exact=BYTE_EXACT_SECRET_FIELDS)


def read_settings_secret_files() -> dict[str, str]:
    found = read_secret_files(secrets_dir(), SECRET_FILE_FIELDS, OPTIONAL_SECRET_FILE_FIELDS)
    return with_file_variables(found, SECRET_FILE_VARIABLES, OPTIONAL_SECRET_FILE_FIELDS)
