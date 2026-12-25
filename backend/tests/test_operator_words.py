"""``OperatorWords`` (#1648): the errors whose text a log line may hold are known one by one, and
none is raised with anything but fixed words, names and numbers of this code."""

import ast
import importlib
from pathlib import Path

import pytest

from classbeat.operator_words import OperatorWords

SRC = Path(__file__).resolve().parents[1] / "src" / "classbeat"
MODULES = (
    "admin.maint_role",
    "auth.oidc.provider",
    "auth.player_events",
    "config_passkeys",
    "config_roles",
    "crypto.keks",
    "db.role_check",
    "mail",
    "player.base_url_policy",
    "spotdown.url_policy",
    "swedebeat_gateway.url_policy",
)
MARKED = {
    "AppSecretMissing",
    "DatabaseRoleError",
    "EventSignerRefused",
    "GatewayUrlRefused",
    "KekError",
    "MailError",
    "MaintRoleError",
    "ModelProviderRefused",
    "OidcConfigError",
    "PasskeySettingsRefused",
    "PlayerUrlRefused",
    "SecretFileNotText",
    "SecretFileUnreadable",
    "SettingRefused",
    "SettingsRefused",
    "SpotdownUrlRefused",
}
# What a text may be put together from, each checked by hand: names of settings, files and
# variables, constants of the code, numbers, an error's type, and texts that keep this same rule.
PARTS = {
    "', '.join(VALUES)",
    "', '.join(refused)",  # names of environment variables
    "'; '.join(found)",  # fixed words, with names of the shipped schema
    "'; it '.join(found)",
    "DATABASE_DRIVER",
    "FILE_NAME",
    "KEY_MAX",
    "KEY_MIN",
    "MIN_APP_SECRET_BYTES",
    "SIGNING_KEYS_FILE",
    "exc",  # OidcConfigError: KeysetRefused or SignerRefused, whose words are fixed
    "field",
    "field_name",
    "info.field_name",
    "name",
    "problem",  # rp_id_problem's rules
    "provider",  # the setting is one of a fixed list
    "reason",  # an operating system error's name
    "refusal",  # player.base_url_policy's rules
    "refusal_words(refused)",
    "rule",
    "str(exc)",  # EventSignerRefused: an OidcConfigError
    "type(exc).__name__",
    "words",  # settings_start.refusal_words
}


def _marked_classes(root: type = OperatorWords) -> set[str]:
    found: set[str] = set()
    for sub in root.__subclasses__():
        found |= {sub.__name__} | _marked_classes(sub)
    return found


def test_the_marked_errors_are_known() -> None:
    for module in MODULES:
        importlib.import_module(f"classbeat.{module}")
    assert _marked_classes() == MARKED
    for path in SRC.rglob("*.py"):  # no other module marks one
        if "(OperatorWords" in path.read_text("utf-8"):
            module = ".".join(path.relative_to(SRC).with_suffix("").parts)
            assert module in {*MODULES, "operator_words"}, path


def _parts(node: ast.expr) -> set[str]:
    """What ``node`` is put together from, constants left out."""
    if isinstance(node, ast.Constant):
        return set()
    if isinstance(node, ast.JoinedStr):
        return set().union(*(_parts(value) for value in node.values))
    if isinstance(node, ast.FormattedValue):
        return _parts(node.value)
    if isinstance(node, ast.BinOp):
        return _parts(node.left) | _parts(node.right)
    return {ast.unparse(node)}


@pytest.mark.parametrize("name", sorted(MARKED))
def test_a_marked_error_is_raised_with_fixed_words(name: str) -> None:
    raised = 0
    for path in SRC.rglob("*.py"):
        text = path.read_text("utf-8")
        if name not in text:
            continue
        for node in ast.walk(ast.parse(text)):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name)
                and node.func.id == name
            ):
                raised += 1
                for part in (*node.args, *(k.value for k in node.keywords)):
                    assert _parts(part) <= PARTS, f"{path.name}:{node.lineno}"
    assert raised >= 1


def test_the_settings_modules_raise_no_other_value_error() -> None:
    """A plain ``ValueError`` of a settings check is told by its type alone, so an operator would
    not read which rule was broken."""
    for path in SRC.glob("config*.py"):
        assert "raise ValueError(" not in path.read_text("utf-8"), path.name
