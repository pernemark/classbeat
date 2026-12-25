"""Test helper (#1672): reads our code for what its log lines are given.

A value is allowed by its kind: a name or an attribute, a number worked out from them, one of
``CALLS``, and an error itself, which the formatter writes by ``log_error_policy``. Everything that
puts a text together (an f-string, ``%``, ``+``, ``format``, ``join``, ``str`` of anything but an
id) is refused, as is a name that was given an error's text earlier in the function.
"""

import ast
from collections.abc import Iterator

LOG_CALLS = {
    "debug",
    "info",
    "warning",
    "warn",
    "error",
    "exception",
    "critical",
    "fatal",
    "log",
}
# What a value may be worked out with: counts and times, the rules' own functions, and wording
# that a pure module of ours makes from fixed words.
CALLS = {
    "_load_average",
    "_printable",
    "analysis_times.to_ms",
    "clock",
    "counts",
    "describe_database_error",
    "dict",
    "len",
    "log.extra",
    "matched.counts",
    "outage_policy.log_message",
    "printable",
    "request_fields",
    "round",
    "short_path",
    "sorted",
    "time.perf_counter",
}
# What may be read of an error at hand: fixed words that its class was made with.
OF_AN_ERROR = {"category", "why"}
# What holds an error's text, whatever the error is called.
TEXT_OF_AN_ERROR = {"args", "strerror", "filename", "errors", "diag", "statement", "params"}
# A request's address, its headers.
OF_A_REQUEST = {"url", "raw_path", "query_string", "query_params", "headers", "cookies"}
REQUEST_WORDS = {"path", "url", "query"}

Function = ast.FunctionDef | ast.AsyncFunctionDef | ast.Module


def _own_nodes(function: Function) -> Iterator[ast.AST]:
    """The nodes of ``function`` without those of the functions inside it."""
    waiting: list[ast.AST] = list(ast.iter_child_nodes(function))
    while waiting:
        node = waiting.pop(0)
        yield node
        if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            waiting += ast.iter_child_nodes(node)


def _names(target: ast.AST) -> set[str]:
    return {node.id for node in ast.walk(target) if isinstance(node, ast.Name)}


def _is_error_type(annotation: ast.expr | None) -> bool:
    if annotation is None:
        return False
    return any(name.endswith(("Error", "Exception")) for name in _names(annotation))


class Scan:
    """One function: the names that hold an error, and those that hold an error's text."""

    def __init__(self, function: Function, outer: "Scan | None" = None) -> None:
        self.nodes = list(_own_nodes(function))
        self.errors: set[str] = set() if outer is None else set(outer.errors)
        self.texts: set[str] = set() if outer is None else set(outer.texts)
        if not isinstance(function, ast.Module):
            every = function.args
            for argument in (*every.posonlyargs, *every.args, *every.kwonlyargs):
                if _is_error_type(argument.annotation):
                    self.errors.add(argument.arg)
        given = list(self._given())
        while True:
            before = len(self.errors), len(self.texts)
            for names, value in given:
                if self._holds_text(value):
                    self.texts |= names
                elif self._is_error(value):
                    self.errors |= names
            if before == (len(self.errors), len(self.texts)):
                break

    def _given(self) -> Iterator[tuple[set[str], ast.expr]]:
        """What each name is given: by ``=``, ``+=``, ``:=``, ``for``, ``with`` or ``append``."""
        for node in self.nodes:
            if isinstance(node, ast.ExceptHandler) and node.name:
                self.errors.add(node.name)
            elif isinstance(node, ast.Assign):
                yield set().union(*(_names(target) for target in node.targets)), node.value
            elif isinstance(node, ast.AnnAssign | ast.AugAssign | ast.NamedExpr) and node.value:
                yield _names(node.target), node.value
            elif isinstance(node, ast.For | ast.AsyncFor | ast.comprehension):
                yield _names(node.target), node.iter
            elif (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr in {"append", "add", "extend", "insert", "update", "write"}
            ):
                for argument in (*node.args, *(keyword.value for keyword in node.keywords)):
                    yield _names(node.func.value), argument

    def _is_error(self, value: ast.expr) -> bool:
        """``value`` is an error, or a collection of them."""
        return any(
            (isinstance(node, ast.Name) and node.id in self.errors)
            or (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr == "exception"
                and not node.args
            )
            for node in _outside_calls(value)
        )

    def _holds_text(self, value: ast.expr) -> bool:
        for node in ast.walk(value):
            if isinstance(node, ast.Name) and node.id in self.texts:
                return True
            if isinstance(node, ast.Attribute) and node.attr in {"format_exc", "format_exception"}:
                return True
            if (
                isinstance(node, ast.Attribute)
                and node.attr in TEXT_OF_AN_ERROR
                and _names(node.value) & self.errors
            ):
                return True
            put_together: list[ast.expr] = []
            if isinstance(node, ast.FormattedValue):
                put_together = [node.value]
            elif isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod | ast.Add):
                put_together = [node.left, node.right]
            elif isinstance(node, ast.Call) and _makes_text(node.func):
                put_together = [*node.args, *(keyword.value for keyword in node.keywords)]
            if any(self._is_error(part) for part in put_together):
                return True
        return False

    def refused(self, value: ast.expr) -> str | None:
        """Why ``value`` may not be given to a log line; ``None`` when it may."""
        words = ast.unparse(value)
        if isinstance(value, ast.Constant):
            return "a request's part" if value.value in REQUEST_WORDS else None
        if isinstance(value, ast.Name):
            return f"{words}: holds an error's text" if value.id in self.texts else None
        if isinstance(value, ast.Attribute):
            return self._refused_attribute(value)
        if isinstance(value, ast.Call):
            return self._refused_call(value)
        parts: list[ast.expr | None]
        if isinstance(value, ast.BinOp) and isinstance(value.op, ast.Sub | ast.Mult):
            parts = [value.left, value.right]
        elif isinstance(value, ast.BoolOp):
            parts = [*value.values]
        elif isinstance(value, ast.IfExp):  # its test is not written
            parts = [value.body, value.orelse]
        elif isinstance(value, ast.Subscript):
            parts = [value.value]
        elif isinstance(value, ast.Dict):
            parts = [*value.keys, *value.values]
        else:
            return f"{words}: {type(value).__name__}"
        return next((why for part in parts if part and (why := self.refused(part))), None)

    def _refused_attribute(self, value: ast.Attribute) -> str | None:
        words, base = ast.unparse(value), value.value
        if value.attr == "__name__" and isinstance(base, ast.Call):
            return None if ast.unparse(base.func) == "type" else words
        if value.attr in TEXT_OF_AN_ERROR | OF_A_REQUEST:
            return words
        if isinstance(base, ast.Name) and base.id in self.errors:
            return None if value.attr in OF_AN_ERROR else words
        return self.refused(base)

    def _refused_call(self, value: ast.Call) -> str | None:
        words, name = ast.unparse(value), ast.unparse(value.func)
        arguments = [*value.args, *(keyword.value for keyword in value.keywords)]
        if name == "str":  # an id as text
            of = arguments[0] if len(arguments) == 1 else None
            last = of.id if isinstance(of, ast.Name) else getattr(of, "attr", "")
            return None if last == "id" or last.endswith("_id") else words
        if name.endswith(".items") and not arguments and isinstance(value.func, ast.Attribute):
            return self.refused(value.func.value)
        if name not in CALLS:
            return words
        if name in {"len", "describe_database_error"}:  # says nothing of what it is given
            return None
        return next((why for part in arguments if (why := self.refused(part))), None)


def _outside_calls(value: ast.AST) -> Iterator[ast.AST]:
    """The nodes of ``value`` that are not only handed to a call or read from (``f(exc)`` and
    ``exc.code`` are no error any more)."""
    yield value
    if isinstance(value, ast.Call | ast.Attribute):
        return
    for child in ast.iter_child_nodes(value):
        yield from _outside_calls(child)


def _makes_text(function: ast.expr) -> bool:
    if isinstance(function, ast.Attribute):
        return function.attr in {"format", "join", "format_map", "dumps"}
    return isinstance(function, ast.Name) and function.id in {"str", "repr", "format", "ascii"}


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
            found += [f"{node.lineno}: {why}" for part in given if (why := scan.refused(part))]
    return seen, found
