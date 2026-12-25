"""``OperatorWords`` (#1648): the errors whose text a log line may hold are known one by one, and
none is raised with anything but fixed words and what ``operator_words`` makes of the few other
kinds of thing (#1672). The type checker holds the same rule (``LiteralString``); these tests hold
it where a value has no type."""

import ast
import importlib
import re
from inspect import isfunction
from pathlib import Path
from typing import LiteralString, get_type_hints

import pytest

from classbeat import operator_words
from classbeat.operator_words import OperatorWords

SRC = Path(__file__).resolve().parents[1] / "src" / "classbeat"
MODULES = (
    "admin.maint_role",
    "auth.oauth_client",
    "auth.oauth_idtoken",
    "auth.oidc.keyset_policy",
    "auth.oidc.provider",
    "auth.oidc.signing",
    "auth.player_events",
    "config_passkeys",
    "config_roles",
    "crypto.keks",
    "db.migrations_connect",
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
    "IdTokenError",
    "KekError",
    "KeysetRefused",
    "MailError",
    "MaintRoleError",
    "MigrationsNotConnected",
    "ModelProviderRefused",
    "OidcConfigError",
    "PasskeySettingsRefused",
    "PlayerUrlRefused",
    "ProviderError",
    "SecretFileNotText",
    "SecretFileUnreadable",
    "SettingRefused",
    "SettingsRefused",
    "SignerRefused",
    "SpotdownUrlRefused",
}
# The kinds of thing a text may name, each made by its own function of ``operator_words``.
KINDS = {
    "broken_rule",
    "database_object",
    "error_type",
    "field_of",
    "known_name",
    "number",
    "system_error",
    "variable_name",
    "words_of",
}


def _classes(root: type[OperatorWords] = OperatorWords) -> set[type[OperatorWords]]:
    found: set[type[OperatorWords]] = set()
    for sub in root.__subclasses__():
        found |= {sub} | _classes(sub)
    return found


def test_the_marked_errors_are_known() -> None:
    for module in MODULES:
        importlib.import_module(f"classbeat.{module}")
    assert {marked.__name__ for marked in _classes()} == MARKED
    for path in SRC.rglob("*.py"):  # no other module marks one
        if "(OperatorWords" in path.read_text("utf-8"):
            module = ".".join(path.relative_to(SRC).with_suffix("").parts)
            assert module in {*MODULES, "operator_words"}, path


def _is_literal(annotation: ast.expr | None) -> bool:
    """Whether a name or a function's answer is declared as fixed words."""
    return annotation is not None and "LiteralString" in ast.unparse(annotation)


Function = ast.FunctionDef | ast.AsyncFunctionDef


class Words:
    """What one module and one of its functions declare to be fixed words."""

    def __init__(self, tree: ast.Module) -> None:
        self.constants: set[str] = set()
        self.functions: set[str] = set()
        for node in ast.walk(tree):
            if isinstance(node, Function) and _is_literal(node.returns):
                self.functions.add(node.name)
        for node in tree.body:
            if isinstance(node, ast.Assign | ast.AnnAssign):
                targets = node.targets if isinstance(node, ast.Assign) else [node.target]
                self.constants |= {ast.unparse(target) for target in targets}
            elif isinstance(node, ast.ImportFrom):
                self.constants |= {n.asname or n.name for n in node.names if n.name.isupper()}
                self.functions |= IMPORTED & {n.name for n in node.names}

    def refused(self, node: ast.expr, within: Function | None) -> list[str]:
        """The parts of ``node`` that are not fixed words by their kind."""
        parts: list[ast.expr]
        if isinstance(node, ast.Constant):
            return []
        if isinstance(node, ast.JoinedStr):
            parts = node.values
        elif isinstance(node, ast.FormattedValue):
            parts = [node.value]
        elif isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
            parts = [node.left, node.right]
        elif isinstance(node, ast.Call) and self._is_join(node):
            parts = [getattr(node.args[0], "elt", node.args[0])]
        elif isinstance(node, ast.Call):
            known = KINDS | self.functions
            return [] if ast.unparse(node.func) in known else [ast.unparse(node)]
        elif isinstance(node, ast.Name) and (
            (node.id.isupper() and node.id in self.constants) or self._declared(node.id, within)
        ):
            return []
        else:
            return [ast.unparse(node)]
        return [why for part in parts for why in self.refused(part, within)]

    def _is_join(self, node: ast.Call) -> bool:
        return (
            isinstance(node.func, ast.Attribute)
            and node.func.attr == "join"
            and isinstance(node.func.value, ast.Constant)
            and len(node.args) == 1
        )

    def _declared(self, name: str, within: Function | None) -> bool:
        """``name`` is declared as fixed words in ``within``, or is given only what is."""
        if within is None:
            return False
        given: list[ast.expr] = []
        for node in ast.walk(within):
            if isinstance(node, ast.arg) and node.arg == name:
                return _is_literal(node.annotation)
            if isinstance(node, ast.AnnAssign) and ast.unparse(node.target) == name:
                return _is_literal(node.annotation)
            if isinstance(node, ast.Assign) and name in map(ast.unparse, node.targets):
                given.append(node.value)
            if isinstance(node, ast.NamedExpr) and node.target.id == name:
                given.append(node.value)
            if isinstance(node, ast.For) and name in _loop_names(node.target):
                given.append(node.iter)
        return bool(given) and all(self._gives_words(value, within) for value in given)

    def _gives_words(self, value: ast.expr, within: Function) -> bool:
        if isinstance(value, ast.Name) and value.id.isupper():
            return value.id in self.constants
        if isinstance(value, ast.Name):
            return self._declared(value.id, within)
        if isinstance(value, ast.Call) and ast.unparse(value.func).endswith(".items"):
            return ast.unparse(value.func).removesuffix(".items") in self.constants
        return not self.refused(value, within)


# Functions of other modules that answer with fixed words, by their own declaration.
IMPORTED = {"queue_problems", "problems_for", "_refusal", "words_from_settings"}


def _loop_names(target: ast.expr) -> set[str]:
    return {node.id for node in ast.walk(target) if isinstance(node, ast.Name)}


def _marked_names(tree: ast.Module) -> set[str]:
    """``MARKED`` without the model providers' own ``ProviderError``, which is not marked."""
    for node in tree.body:
        if isinstance(node, ast.ImportFrom) and node.module == "classbeat.agent.provider":
            return MARKED - {"ProviderError"}
    return MARKED


def _raises(tree: ast.Module) -> list[tuple[ast.Call, Function | None]]:
    """The calls of a marked class, each with the function it stands in."""
    found: list[tuple[ast.Call, Function | None]] = []
    waiting: list[tuple[ast.AST, Function | None]] = [(tree, None)]
    marked = _marked_names(tree)
    while waiting:
        node, within = waiting.pop()
        if isinstance(node, ast.Call) and ast.unparse(node.func).rpartition(".")[2] in marked:
            found.append((node, within))
        for child in ast.iter_child_nodes(node):
            inner = child if isinstance(child, Function) else within
            waiting.append((child, inner))
    return found


def _sources() -> list[tuple[Path, str, ast.Module]]:
    read = [(path, path.read_text("utf-8")) for path in sorted(SRC.rglob("*.py"))]
    return [(path, text, ast.parse(text)) for path, text in read]


def test_a_marked_error_is_raised_with_fixed_words() -> None:
    raised: set[str] = set()
    for path, _, tree in _sources():
        words = Words(tree)
        for call, within in _raises(tree):
            raised.add(ast.unparse(call.func).rpartition(".")[2])
            for part in (*call.args, *(k.value for k in call.keywords)):
                why = words.refused(part, within)
                assert not why, f"{path}:{call.lineno}: {why}"
    assert raised == MARKED


@pytest.mark.parametrize(
    "words",
    [
        "str(exc)",
        'f"bad: {exc}"',
        "name",
        'f"bad: {name}"',
        "exc",
        '"bad: " + name',
        "exc.args[0]",
        'f"bad: {value!r}"',
        '", ".join(names)',
        "RULE % name",
        '"bad: {}".format(name)',
        "found",
    ],
)
def test_a_text_is_refused_by_its_kind_whatever_its_name_is(words: str) -> None:
    source = (
        "RULE = 'x'\n"
        "def f(name: str, names: list[str], value: object) -> None:\n"
        "    found = str(value)\n"
        "    try:\n        g()\n"
        f"    except ValueError as exc:\n        raise SettingRefused({words})\n"
    )
    tree = ast.parse(source)
    [(call, within)] = _raises(tree)
    assert Words(tree).refused(call.args[0], within)


def test_only_the_kinds_turn_another_text_into_fixed_words() -> None:
    """What the type checker is told to believe stands in ``operator_words`` alone, and no marked
    class takes its words in another way."""
    assert get_type_hints(OperatorWords.__init__)["words"] is LiteralString
    for path, text, tree in _sources():
        if path.name != "operator_words.py":
            assert "cast(LiteralString" not in text, path
        for call, _ in _raises(tree):
            lines = text.splitlines()[call.lineno - 1 : call.end_lineno]
            assert not re.search(r"(pyright|type): *ignore", "\n".join(lines)), path
    known = {name for name, made in vars(operator_words).items() if isfunction(made)}
    assert {name for name in known if name != "cast"} == KINDS


def test_a_marked_class_keeps_the_text_it_was_given() -> None:
    for module in MODULES:
        importlib.import_module(f"classbeat.{module}")
    for marked in _classes():
        assert marked.__str__ in {Exception.__str__, OSError.__str__}, marked
        init = marked.__init__
        if init is not OperatorWords.__init__:
            hints = get_type_hints(init)
            assert [hints[name] for name in hints if name != "return"] == [LiteralString], marked


def test_the_settings_modules_raise_no_other_value_error() -> None:
    """A plain ``ValueError`` of a settings check is told by its type alone, so an operator would
    not read which rule was broken."""
    for path in SRC.glob("config*.py"):
        assert "raise ValueError(" not in path.read_text("utf-8"), path.name


@pytest.mark.parametrize(
    ("made", "words"),
    [
        (operator_words.known_name("web", {"web"}, "a role"), "web"),
        (operator_words.known_name("mk5d1c", {"web"}, "a role"), "a role"),
        (operator_words.variable_name("CLASSBEAT_X"), "CLASSBEAT_X"),
        (operator_words.variable_name("mk5d1c\nX"), "a variable"),
        (operator_words.database_object("operator a.===(integer, text[])"), None),
        (operator_words.database_object("built-in set_config in the default of a.b"), None),
        (operator_words.database_object("a.b\nx"), "an object"),
        (operator_words.database_object("postgresql://u:mk5d1c"), "an object"),
        (operator_words.system_error(PermissionError(13, "no", "/mk5d1c")), "EACCES"),
        (operator_words.system_error(OSError("mk5d1c")), "unknown error"),
        (operator_words.error_type(ValueError("mk5d1c")), "ValueError"),
    ],
)
def test_a_value_outside_its_kind_is_not_shown(made: str, words: str | None) -> None:
    assert made not in ("an object", "a variable") if words is None else made == words
