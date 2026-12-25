"""Who may use a replaced session token (#1695, ADR 0003 amendment of 2026-12-25), and proof
that the guard can fail.

A replaced token ends the sessions that took its place and never signs anyone in. So the source may
use ``classbeat.auth.replaced_tokens`` only in the functions listed here: none of them resolves a
session, and a new one fails until it is added with a reason.
"""

import ast
from pathlib import Path

from classbeat.auth import replaced_tokens

SRC = Path(__file__).resolve().parent.parent / "src" / "classbeat"
MODULE = "auth/replaced_tokens"
Found = set[tuple[str, str, str]]  # module, function, what

PUBLIC = {
    name
    for name, value in vars(replaced_tokens).items()
    if getattr(value, "__module__", "") == replaced_tokens.__name__ and callable(value)
} | {"replaced_tokens"}


def scan_source(source: str, module: str, names: set[str] = PUBLIC) -> Found:
    """Uses of the ``names``, new names for them, and any SQL text that names the table."""
    found: Found = set()

    def visit(node: ast.AST, function: str) -> None:
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            function = node.name
        elif isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
            return  # a docstring
        what = None
        if isinstance(node, ast.Attribute):
            what = node.attr
        elif isinstance(node, ast.Name):
            what = node.id
        elif isinstance(node, ast.alias) and node.asname not in (None, node.name):
            what = node.name.rpartition(".")[2]
        elif isinstance(node, ast.Constant) and "replaced_tokens" in str(node.value):
            what = "replaced_tokens"
        if what in names:
            found.add((module, function, what))
        for child in ast.iter_child_nodes(node):
            visit(child, function)

    visit(ast.parse(source), "")
    return found


def test_only_these_functions_use_a_replaced_token() -> None:
    found: Found = set()
    for path in sorted(SRC.rglob("*.py")):
        module = path.relative_to(SRC).with_suffix("").as_posix()
        if module != MODULE:
            found |= scan_source(path.read_text("utf-8"), module)
    assert found == {
        ("auth/session_rotation", "rotate_session", "earlier_tokens"),  # writes
        ("auth/session_rotation", "rotate_session", "remember_rotated"),
        ("auth/sessions", "start_session", "earlier_tokens"),
        ("auth/sessions", "start_session", "remember_signed_in"),
        ("auth/sessions", "start_session", "end_rotated"),  # a sign-in: only what a rotation made
        ("auth/replaced_sign_out", "sign_out_replacements", "replacement_owner"),  # whom to lock
        ("auth/replaced_sign_out", "sign_out_replacements", "end_replacements"),
        ("auth/purge", "purge_expired", "purge_replaced"),
        ("auth/purge", "purge_expired", "replaced_tokens"),  # the name of its count
        ("db/tables", "", "replaced_tokens"),  # the lists of tables, with the reason
        ("auth/export", "", "replaced_tokens"),
    }


def test_only_the_sign_out_routes_end_what_a_sign_in_made() -> None:
    """``sign_out_replacements`` ends sessions of other users too, so its callers count as well."""
    calls: Found = set()
    for path in sorted(SRC.rglob("*.py")):
        module = path.relative_to(SRC).with_suffix("").as_posix()
        source = path.read_text("utf-8")
        calls |= scan_source(source, module, {"sign_out_replacements", "_sign_out_replacements"})
    assert {(module, function) for module, function, _ in calls} == {
        ("auth/routes", "_sign_out_replacements"),
        ("auth/routes", "end_replaced_session"),
        ("auth/routes", "logout"),
        ("auth/routes", "logout_all"),
        ("auth/routes", "delete_session"),
    }


def test_the_names_are_the_modules_own() -> None:
    assert {
        "replaced_tokens",
        "earlier_tokens",
        "remember_rotated",
        "remember_signed_in",
        "_remember",
        "_led_to",
        "end_rotated",
        "replacement_owner",
        "end_replacements",
        "purge_replaced",
    } == PUBLIC


def test_a_new_use_is_found() -> None:
    use = "async def resolve_session(db, token):\n    return await {}(db, token)\n"
    for name in sorted(PUBLIC):
        assert scan_source(use.format(name), "m") == {("m", "resolve_session", name)}
        assert scan_source(use.format(f"module.{name}"), "m") == {("m", "resolve_session", name)}
    renamed = "from classbeat.auth.replaced_tokens import replacement_owner as who\n"
    assert scan_source(renamed, "m") == {("m", "", "replacement_owner")}
    query = "def f(db):\n    return db.execute(text('SELECT 1 FROM replaced_tokens'))\n"
    assert scan_source(query, "m") == {("m", "f", "replaced_tokens")}
