"""Test helper (#1672): reads our code for what its log lines are given.

A list of what is allowed, by kind (``log_scan_names``): fixed words, an error itself (the formatter
writes it by ``log_error_policy``), a value that is listed with the object it is read from, a listed
call, and what is worked out from these. Anything else is refused, so every text put together is. A
name is what it was given in its function, by the same rules. A request's part is refused wherever
it stands in a log call, also where it is only looked at.

Not seen by the scan: a text that comes from a parameter, from another function's result (one that is
not awaited is refused when it was given a text), from a name bound by ``match``, or from a name
that is imported or set by another function. Nor is a log method called by another name, or what
class a listed object has: it is known by how the code writes it. Such a text is written as it is,
so whoever writes or reviews the line has to look where the value comes from.
"""

import ast
from collections.abc import Iterable, Iterator
from enum import IntEnum

from log_scan_names import (
    ADDS,
    CALLS,
    COLLECTS,
    ERROR_OF_AN_ERROR,
    ERROR_TEXTS,
    LOG_CALLS,
    MAKES_TEXT,
    OF_A_REQUEST,
    OF_ANYTHING,
    PAIRS,
    REQUEST_WORDS,
)

Function = ast.FunctionDef | ast.AsyncFunctionDef | ast.Module


def _own_nodes(function: Function) -> Iterator[ast.AST]:
    """The nodes of ``function`` without those of the functions inside it."""
    waiting: list[ast.AST] = list(ast.iter_child_nodes(function))
    while waiting:
        node = waiting.pop(0)
        yield node
        if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            waiting += ast.iter_child_nodes(node)


class Kind(IntEnum):
    """What a value is, the worst of its parts."""

    KNOWN = 0  # words, a number, or what another function returned
    UNKNOWN = 1  # read from an object, and not listed with it
    ERROR = 2
    TEXT = 3  # of an error or a request


def _worst(kinds: Iterable[Kind]) -> Kind:
    return max(kinds, default=Kind.KNOWN)


def _last(value: ast.AST) -> str:
    return value.id if isinstance(value, ast.Name) else getattr(value, "attr", "")


def _given_to(call: ast.Call) -> list[ast.expr]:
    return [*call.args, *(keyword.value for keyword in call.keywords)]


def _read_by_name(call: ast.Call) -> ast.expr | None:
    """``x.name`` for ``getattr(x, "name")``, and ``x["name"]`` for ``x.get("name")``."""
    key = next((part for part in call.args if isinstance(part, ast.Constant)), None)
    if key is None:
        return None
    if ast.unparse(call.func) == "getattr":
        return ast.Attribute(call.args[0], str(key.value), ast.Load())
    if isinstance(call.func, ast.Attribute) and call.func.attr in {"get", "pop"}:
        return ast.Subscript(call.func.value, key, ast.Load())
    return None


def _targets(target: ast.AST) -> set[str]:
    """The names that something is put into: ``a``, ``a[0]``, ``(a, b)``, and ``a.b`` as a whole."""
    if isinstance(target, ast.Name | ast.Attribute):
        return {ast.unparse(target)}
    if isinstance(target, ast.Subscript):
        return _targets(target.value)
    return set().union(*map(_targets, ast.iter_child_nodes(target)))


def _is_error_type(annotation: ast.expr | None) -> bool:
    return annotation is not None and any(
        _last(node).endswith(("Error", "Exception")) for node in ast.walk(annotation)
    )


class Scan:
    """One function: what kind of value each of its names holds."""

    def __init__(self, function: Function, outer: "Scan | None" = None) -> None:
        self.nodes = list(_own_nodes(function))
        self.names: dict[str, Kind] = {} if outer is None else dict(outer.names)
        if not isinstance(function, ast.Module):
            every = function.args
            for argument in (*every.posonlyargs, *every.args, *every.kwonlyargs):
                is_error = _is_error_type(argument.annotation)
                self.names[argument.arg] = Kind.ERROR if is_error else Kind.KNOWN
        given = list(self._given())
        while True:
            before = dict(self.names)
            for names, value in given:
                for name in names:
                    self.names[name] = max(self.names.get(name, Kind.KNOWN), self.kind(value))
            if before == self.names:
                break

    def _given(self) -> Iterator[tuple[set[str], ast.expr]]:
        """What each name is given: by ``=``, ``+=``, ``:=``, ``for``, ``with``, a method that adds
        to it, or a call that prints an error into it."""
        for node in self.nodes:
            if isinstance(node, ast.ExceptHandler) and node.name:
                self.names[node.name] = Kind.ERROR
            elif isinstance(node, ast.Assign):
                yield set().union(*map(_targets, node.targets)), node.value
            elif isinstance(node, ast.AnnAssign | ast.AugAssign | ast.NamedExpr) and node.value:
                yield _targets(node.target), node.value
            elif isinstance(node, ast.For | ast.AsyncFor | ast.comprehension):
                yield _targets(node.target), node.iter
            elif isinstance(node, ast.withitem) and node.optional_vars:
                yield _targets(node.optional_vars), node.context_expr
            elif isinstance(node, ast.Call) and _last(node.func) in ERROR_TEXTS:
                into = set().union(*map(_targets, _given_to(node)))
                yield {name for name in into if self.names.get(name) != Kind.ERROR}, node
            elif (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr in ADDS
            ):
                for value in _given_to(node):
                    yield _targets(node.func.value), value

    def kind(self, value: ast.AST) -> Kind:
        if isinstance(value, ast.Name | ast.Attribute) and _last(value) in ERROR_TEXTS:
            return Kind.TEXT
        if isinstance(value, ast.Name):
            return self.names.get(value.id, Kind.KNOWN)
        if isinstance(value, ast.Attribute):
            return max(self._of_attribute(value), self.names.get(ast.unparse(value), Kind.KNOWN))
        if isinstance(value, ast.Subscript):
            key = value.slice.value if isinstance(value.slice, ast.Constant) else None
            if key in REQUEST_WORDS:
                return Kind.TEXT
            base = self.kind(value.value)
            return base if base > Kind.UNKNOWN else Kind(ast.unparse(value) not in PAIRS)
        if isinstance(value, ast.Call):
            return self._of_call(value)
        if isinstance(value, ast.Await) and isinstance(value.value, ast.Call):
            return self._of_call(value.value, awaited=True)  # an answer from somewhere else
        if isinstance(value, ast.comprehension):  # what it goes over is given to its name
            return Kind.KNOWN
        if isinstance(value, ast.Compare | ast.Lambda | ast.expr_context | ast.operator):
            return Kind.KNOWN
        parts = [value.body, value.orelse] if isinstance(value, ast.IfExp) else None
        worst = _worst(map(self.kind, parts or ast.iter_child_nodes(value)))
        together = isinstance(value, ast.FormattedValue) or (
            isinstance(value, ast.BinOp) and isinstance(value.op, ast.Mod | ast.Add)
        )
        return Kind.TEXT if together and worst == Kind.ERROR else worst

    def _of_attribute(self, value: ast.Attribute) -> Kind:
        name, base = value.attr, self.kind(value.value)
        if name in OF_A_REQUEST or base == Kind.TEXT:
            return Kind.TEXT
        if base == Kind.ERROR and name in ERROR_OF_AN_ERROR:
            return Kind.ERROR
        words = ast.unparse(value)
        if words in PAIRS or (name == "__name__" and words.startswith("type(")):
            return Kind.KNOWN
        return Kind.TEXT if base == Kind.ERROR else Kind.UNKNOWN

    def _of_call(self, value: ast.Call, *, awaited: bool = False) -> Kind:
        name, words = _last(value.func), ast.unparse(value.func)
        if words == "sys.exc_info" or (name == "exception" and not value.args):
            return Kind.ERROR
        read = _read_by_name(value)
        if read is not None:
            return self.kind(read)
        if words == "type" or words in OF_ANYTHING:
            return Kind.KNOWN
        if name in ERROR_TEXTS:
            return Kind.TEXT
        given = Kind.KNOWN if awaited else _worst(map(self.kind, _given_to(value)))
        if name in MAKES_TEXT:
            return Kind.TEXT if given == Kind.ERROR else given
        if words in COLLECTS:
            return given
        if isinstance(value.func, ast.Attribute) and self.kind(value.func.value) >= Kind.ERROR:
            return Kind.TEXT
        return Kind.TEXT if given == Kind.TEXT else Kind.KNOWN

    def refused(self, value: ast.expr) -> str | None:
        """Why ``value`` may not be given to a log line; ``None`` when it may."""
        if isinstance(value, ast.Constant):
            return None
        if isinstance(value, ast.Name | ast.Attribute | ast.Subscript):
            kind = self.kind(value)
            return (
                None if kind in (Kind.KNOWN, Kind.ERROR) else f"{ast.unparse(value)}: {kind.name}"
            )
        if isinstance(value, ast.Call):
            return self._refused_call(value)
        if isinstance(value, ast.IfExp):  # its test is not written
            parts = [value.body, value.orelse]
        elif isinstance(value, ast.BinOp) and isinstance(value.op, ast.Sub | ast.Mult):
            parts = [value.left, value.right]
        elif isinstance(value, ast.BoolOp | ast.Dict):
            parts = [part for part in ast.iter_child_nodes(value) if isinstance(part, ast.expr)]
        else:
            return f"{ast.unparse(value)}: {type(value).__name__}"
        return next((why for part in parts if (why := self.refused(part))), None)

    def _refused_call(self, value: ast.Call) -> str | None:
        words, name, given = ast.unparse(value), ast.unparse(value.func), _given_to(value)
        if name == "str":  # an id as text
            last = _last(given[0]) if len(given) == 1 else ""
            known = (last == "id" or last.endswith("_id")) and self.kind(given[0]) == Kind.KNOWN
            return None if known else words
        if name.endswith(".items") and not given and isinstance(value.func, ast.Attribute):
            return self.refused(value.func.value)
        if name not in CALLS | OF_ANYTHING:
            return words
        parts = [] if name in OF_ANYTHING else given
        return next((why for part in parts if (why := self.refused(part))), None)


def _of_a_request(node: ast.AST) -> bool:
    """What stands nowhere in a log call: not in a test, a key, ``len`` or ``exc_info`` either."""
    if isinstance(node, ast.Constant):
        return node.value in REQUEST_WORDS
    return isinstance(node, ast.Attribute) and node.attr in OF_A_REQUEST | ERROR_TEXTS


def _is_log_call(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in LOG_CALLS
        and bool(node.args or node.keywords)  # ``task.exception()`` reads one
    )


def log_calls(tree: ast.Module) -> tuple[int, list[str]]:
    """How many log calls ``tree`` has, and what is refused in them, each with its line."""
    seen, found = 0, list[str]()
    waiting: list[tuple[Function, Scan | None]] = [(tree, None)]
    while waiting:
        function, outer = waiting.pop()
        scan = Scan(function, outer)
        for node in scan.nodes:
            if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
                waiting.append((node, scan))
            if not _is_log_call(node):
                continue
            assert isinstance(node, ast.Call)
            seen += 1
            given = [*node.args, *(k.value for k in node.keywords if k.arg != "exc_info")]
            found += [
                f"{node.lineno}: a request's part" for part in ast.walk(node) if _of_a_request(part)
            ]
            found += [f"{node.lineno}: {why}" for part in given if (why := scan.refused(part))]
    return seen, found
