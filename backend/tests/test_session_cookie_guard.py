"""Who may write or clear the session cookie (#1685, ADR 0003 amendment of 2026-12-25), and proof
that the guard can fail.

The scan lists every place in the source that can put a ``Set-Cookie`` in an answer, by function.
A new one fails until it is added here with a reason: clearing the session cookie is only for the
answer to an act that ends the browser's own session.
"""

import ast
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parent.parent / "src"
WRITERS = {"set_cookie", "delete_cookie"}  # Starlette's
SESSION = {"set_session_cookie", "clear_session_cookie", "SESSION_COOKIE"}
IN_TEXT = ("set-cookie", "clear-site-data", "classbeat_session")
Found = set[tuple[str, str, str]]  # module, function, what


def scan_source(source: str, module: str) -> Found:
    """Uses of the names above and texts that spell one; imports and docstrings are not uses."""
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
            what = node.name.rpartition(".")[2]  # a new name hides every later use
        elif isinstance(node, ast.Constant) and isinstance(node.value, str | bytes):
            raw = node.value
            text = raw.decode("latin-1") if isinstance(raw, bytes) else raw
            what = next((part for part in IN_TEXT if part in text.lower()), text)
        if what in WRITERS | SESSION | set(IN_TEXT):
            found.add((module, function, what))
        for child in ast.iter_child_nodes(node):
            visit(child, function)

    visit(ast.parse(source), "")
    return found


def everything() -> Found:
    found: Found = set()
    for path in sorted((SRC / "classbeat").rglob("*.py")):
        module = path.relative_to(SRC / "classbeat").with_suffix("").as_posix()
        found |= scan_source(path.read_text("utf-8"), module)
    return found


def users_of(what: str) -> set[tuple[str, str]]:
    return {(module, function) for module, function, name in everything() if name == what}


LAZY = {("auth/__init__", ""), ("auth/lazy", "")}  # the package's list of names, no use


def test_only_an_act_that_ends_the_browsers_own_session_clears_its_cookie() -> None:
    assert users_of("clear_session_cookie") - LAZY == {
        ("auth/routes", "logout"),
        ("auth/routes", "logout_all"),
        ("auth/routes", "delete_session"),  # only when it is this browser's own session
        ("account/routes", "post_delete"),
    }


def test_only_a_sign_in_or_a_rotation_sets_it() -> None:
    assert users_of("set_session_cookie") - LAZY == {
        ("auth/signin_routes", "sign_in"),
        ("auth/signin_routes", "reauthenticate"),
        ("auth/passkey_signin_routes", "signin_finish"),
        ("auth/passkey_reauth_routes", "reauth_finish"),
        ("auth/oauth_routes", "callback"),
        ("auth/mfa_routes", "confirm_enrollment"),
        ("auth/mfa_routes", "_second_factor_endpoint"),
    }


def test_no_answer_writes_a_cookie_in_another_way() -> None:
    writers = users_of("set_cookie") | users_of("delete_cookie")
    assert {module for module, _ in writers} == {"auth/cookies", "auth/oidc/flow"}
    assert users_of("SESSION_COOKIE") - LAZY == {
        ("auth/cookies", ""),
        ("auth/cookies", "set_session_cookie"),
        ("auth/cookies", "clear_session_cookie"),
        ("auth/deps", "resolve_request"),  # reads
        ("auth/deps", "request_session_token"),  # reads
    }
    assert users_of("classbeat_session") == {("auth/cookies", "")}
    assert users_of("set-cookie") == {("log", "")}  # the redaction pattern
    assert users_of("clear-site-data") == set()


@pytest.mark.parametrize(
    ("source", "what"),
    [
        ("def f(r): clear_session_cookie(r)", "clear_session_cookie"),
        ("def f(r): auth.clear_session_cookie(r)", "clear_session_cookie"),
        ("def f(r): getattr(auth, 'clear_session_cookie')(r)", "clear_session_cookie"),
        ("def f(q): q.state.clear_session_cookie = True", "clear_session_cookie"),
        ("def f():\n from a.cookies import clear_session_cookie as c", "clear_session_cookie"),
        ("async def f(r): r.delete_cookie('x')", "delete_cookie"),
        ("def f(r): r.set_cookie('x', '', max_age=0)", "set_cookie"),
        ("def f(r): r.headers['Set-Cookie'] = 'x'", "set-cookie"),
        ("def f(r): r.raw_headers.append((b'set-cookie', b'x'))", "set-cookie"),
        ("def f(r): r.headers['Clear-Site-Data'] = '\"cookies\"'", "clear-site-data"),
        ("def f(r): return f'__Host-classbeat_session={r}'", "classbeat_session"),
    ],
)
def test_the_scan_finds(source: str, what: str) -> None:
    assert scan_source(source, "m") == {("m", "f", what)}


def test_the_scan_leaves_words_and_imports_alone() -> None:
    source = '"""set-cookie"""\nfrom a import clear_session_cookie\ndef f(request): request.cookies'
    assert scan_source(source, "m") == set()
