"""Errors whose text a log line may hold (#1648). Pure: no I/O.

A log line names an error by its type and place, never by its text (``log_error_policy``): a text
can quote a value. An error that tells an operator what to repair is the exception: its class is
marked with ``OperatorWords``, which promises that every text it is raised with is fixed words of
this code, a setting's or a secret file's name at most, and never a value, a library's text or
anything from a request (``tests/test_operator_words.py`` holds the list of these classes).
"""


class OperatorWords:
    """The mark: ``class KekError(OperatorWords, RuntimeError)``."""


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
