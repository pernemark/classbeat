"""Which jobs may run without a MOWL connection (ADR 0043 section 6, #1664; pure: no database, no
network, no settings read).

An **allowlist** of exactly three: the reading of a request (``interpret_request``), a sketch
(``design_draft`` in mode ``sketch``) and a change of a sketch (``revise_draft`` with the server
field ``sketch_base``). Every other job whose input has a ``mowl_connection_id`` names one, or it is
not created. Three layers use the same rule: the input models (``OPTIONAL_CONNECTIONS``,
``jobs.inputs``), every create (``jobs.bound_admit``: ``may_lack``) and the database (the check
``jobs_mowl_connection``, migration 0086). ``tests/test_without_mowl_policy.py`` keeps them equal.

``allowed`` decides who may use it, from ``CLASSBEAT_SKETCH_WITHOUT_MOWL``: today a MOWL account is
a barrier in front of every model call, so opening sign-up to everyone must not by itself open
free model calls to everyone.
"""

from collections.abc import Mapping
from typing import Any, Final, Literal

FIELD: Final = "mowl_connection_id"
NOT_CONNECTED: Final = "not_connected"
# The hand-off's answer when the class's next step needs MOWL and the user has none (never stored).
NEEDS_MOWL: Final = "needs_mowl"

Setting = Literal["invite_only", "always", "never"]
DEFAULT: Final[Setting] = "invite_only"


def allowed(setting: Setting, signup_mode: str) -> bool:
    """Whether a user with no MOWL connection may start with a sketch. ``invite_only``: only while
    sign-up needs an invite (or is closed), by the **effective** mode; an unknown value is no."""
    if setting == "always":
        return True
    return setting == "invite_only" and signup_mode in ("invite", "closed")


def may_lack(kind: str, stored: Mapping[str, Any]) -> bool:
    """Whether a job of this kind with this stored input may have no MOWL connection."""
    if kind == "interpret_request":
        return True
    if kind == "design_draft":
        return stored.get("mode") == "sketch"
    return kind == "revise_draft" and stored.get("sketch_base") is True


def lacks(stored: Mapping[str, Any]) -> bool:
    """The stored input has the field and no connection in it."""
    return FIELD in stored and not isinstance(stored[FIELD], str)
