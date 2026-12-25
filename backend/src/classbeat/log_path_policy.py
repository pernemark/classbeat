"""What a log line says of a request (#1648). Pure: no I/O.

``request_fields`` is the one place that decides it, for the access line, the refusals of the body
limit and any later line: the method, and the path up to the first character that no address of the
app has. A query or a fragment never follows, whatever its mark looks like: ``?`` and ``#``
as they are, percent-encoded any number of times, ``;``, ``&``, or a sign that only resembles one.
The rule says what may stay, so it needs no list of what must go. The shipped swag site cuts its
access log the same way (docs/runbooks/swag-classbeat.subdomain.conf, ``$classbeat_path``).
"""

import re
from collections.abc import Mapping
from typing import Any, Final

OTHER: Final = "other"
METHODS: Final = frozenset(
    {"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "TRACE", "CONNECT"}
)
# ASCII letters and digits, ``/``, ``.``, ``_`` and ``-``: what the app's own paths are made of.
_PLAIN = re.compile(r"/[A-Za-z0-9/._-]*")


def path_only(path: str) -> str:
    """``path`` up to its first character outside the plain set; ``other`` if it is not a path."""
    found = _PLAIN.match(path)
    return OTHER if found is None else found.group()


def method_word(method: str) -> str:
    """The method, or ``other``: a client may send any word as one."""
    return method if method in METHODS else OTHER


def request_fields(scope: Mapping[str, Any]) -> dict[str, str]:
    """``method`` and ``path`` of an ASGI scope, for a log line's ``extra``. The path is the
    scope's own, never a URL put together with the ``Host`` header."""
    return {
        "method": method_word(str(scope.get("method", ""))),
        "path": path_only(str(scope.get("path", ""))),
    }
