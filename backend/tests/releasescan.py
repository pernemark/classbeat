"""Finds every place in the source that can give a rate-limit slot back (#1610).

It does not decide what an object is: **every** mention of a watched name counts, whatever stands
before the dot, and the caller lists the ones that are something else. Seen: a call, a method
passed on or kept (``add_task(attempt.succeed)``), the name as a whole string (``getattr``,
``methodcaller``) and an import of the writes below the limiter. Not seen: a name built at run time.
A wrapper is seen where it does the release.
"""

import ast
from collections.abc import Iterator
from pathlib import Path

METHODS = frozenset({"succeed", "release"})  # ``Attempt.succeed``, ``RateLimiter.release``
WRITES = frozenset({"give_back", "forget", "limit_statement"})  # ``auth.limit_writes``
HELPER = "give_back_after_commit"

AFTER = "after the commit"  # ``await give_back_after_commit(x.succeed())``
BEFORE = "before the commit"  # ``await x.succeed()``
OTHER = "neither"  # anything else: never right for a slot

Sites = dict[tuple[str, str], list[tuple[str, str]]]  # (file, function) -> (expression, kind)


def _mentions(node: ast.AST) -> bool:
    match node:
        case ast.Attribute(attr=name):
            return name in METHODS | WRITES
        case ast.Constant(value=str(text)):  # a dotted path too: "ratelimit.Attempt.succeed"
            return text.rpartition(".")[2] in METHODS | WRITES
        case ast.MatchClass(kwd_attrs=names):  # ``case Attempt(succeed=give)``
            return not METHODS.isdisjoint(names)
        case ast.Name(id=name) | ast.alias(name=name):
            return name in WRITES
        case _:
            return False


def _kind(node: ast.AST, parents: list[ast.AST]) -> str:
    """``parents`` from the outermost to the direct one."""
    match [*parents[-3:], node]:
        case [*_, ast.Await(), ast.Call(func=func), _] if func is node:
            return BEFORE
        case [
            ast.Await(),
            ast.Call(func=ast.Name(id=name) | ast.Attribute(attr=name), args=[only], keywords=[]),
            ast.Call(func=func) as call,
            _,
        ] if name == HELPER and only is call and func is node:
            return AFTER
        case _:
            return OTHER


def _walk(node: ast.AST, parents: list[ast.AST]) -> Iterator[tuple[ast.AST, list[ast.AST]]]:
    yield node, parents
    for child in ast.iter_child_nodes(node):
        yield from _walk(child, [*parents, node])


def sites_in(source: str) -> dict[str, list[tuple[str, str]]]:
    """By function (``outer.inner``, ``Class.method``, ``""`` for the module), in source order."""
    found: dict[str, list[tuple[str, str]]] = {}
    scopes = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
    for node, parents in _walk(ast.parse(source), []):
        if _mentions(node):
            function = ".".join(p.name for p in parents if isinstance(p, scopes))
            found.setdefault(function, []).append((ast.unparse(node), _kind(node, parents)))
    return found


def modules(root: Path) -> list[Path]:
    return sorted(root.rglob("*.py"))


def scan(root: Path) -> Sites:
    return {
        (path.relative_to(root).as_posix(), function): sites
        for path in modules(root)
        for function, sites in sites_in(path.read_text(encoding="utf-8")).items()
    }
