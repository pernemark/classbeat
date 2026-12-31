"""The owner's lock (ADR 0005 section 2, "Lock order"; #1687, #1718, #1717): the first lock of a
transaction that takes it, before any other row of the owner. In ``classbeat.auth`` because it
locks the user's row (guard 8); apart from ``owners``, whose ``lock_owner_row`` the maint role
calls: that role may take no advisory lock (guard 11).

Two locks, always both and in this order:

1. the owner's advisory lock, which every other path that calls this takes;
2. the user's row, ``FOR NO KEY UPDATE``. Every account delete locks that row before anything
   else, the operator's too, so none of them runs beside the caller, and it keeps out a worker's
   fence that is ``alone`` (``classbeat.jobs.fence``). The other fences and the foreign key checks
   of the owner's rows only share the row, and are not held up.

Never call it in a transaction that already holds the user's row as shared (a fence,
``hold_owner_row``, an insert of an owned row): two such transactions, or one and an account
delete, would each wait for the other to let go of its share.

A wait past the role's ``lock_timeout`` changed nothing in its transaction, so the web answers it
503 ``busy`` instead of 500 (#1688; ``timed_out``, read by ``middleware.database_error_response``).
The error keeps its class, so the worker and the purge see what they saw. A caller whose request has
already changed, used up or ended something passes ``retryable=False``, and its failure stays the
500 of an unknown outcome: a commit of its own, a player told of a disconnect, a one-time code or
token (the Spotify and player callbacks, the MOWL QR status). A password connect (MOWL, SwedeBeat)
stores nothing before the lock and the same request may be sent again, so it stays retryable.
"""

from typing import Final

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat.auth.owners import lock_owner_row
from classbeat.context import UserContext

# The key's namespace, so it never shares a key with another advisory lock.
OWNER_LOCK_NAMESPACE: Final = "classbeat.jobs.owner:"
_LOCK_OWNER: Final = text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))")
_LOCK_NOT_AVAILABLE: Final = "55P03"  # the SQLSTATE of a lock_timeout
_TIMED_OUT: Final = "classbeat: the owner's lock timed out"  # a note on the error


def timed_out(exc: BaseException) -> bool:
    """Whether this is a retryable timeout of ``lock_owner``."""
    return _TIMED_OUT in getattr(exc, "__notes__", ())


async def lock_owner(db: AsyncSession, ctx: UserContext, *, retryable: bool = True) -> None:
    """The owner's advisory lock and then their row, held until the caller's transaction ends."""
    try:
        await db.execute(_LOCK_OWNER, {"key": f"{OWNER_LOCK_NAMESPACE}{ctx.user_id}"})
        await lock_owner_row(db, ctx.user_id)
    except DBAPIError as exc:
        if retryable and getattr(exc.orig, "sqlstate", None) == _LOCK_NOT_AVAILABLE:
            exc.add_note(_TIMED_OUT)
        raise
