"""Which secret files may be missing or stand elsewhere (moved out of ``classbeat.config``, #1672,
which re-exports them and holds the list of the files). Pure: no I/O."""

from typing import Final, LiteralString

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
