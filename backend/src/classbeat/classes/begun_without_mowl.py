"""A class begun without a MOWL connection (ADR 0043 section 6, #1664).

A class is one when any of its readings was admitted with no ``mowl_connection_id``: the stored
input says so, whatever the user has connected since. Then:

- the hand-off (``interpretation``) uses the user's **current** connection where the reading had
  none, and answers ``needs_mowl`` (never stored: the class waits) when the design needs one;
- the song search starts only on a press (``song_fill``: ``press_needed``), never by itself;
- the confirm screen says that the user's own playlists come with MOWL, only when the words seem to
  name one (``names_own_music``).

A reading that named a connection is not touched: its hand-off uses that id, as before.
"""

import re
from typing import Any, Final
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat import connections
from classbeat.context import UserContext
from classbeat.jobs.without_mowl_policy import lacks

PRESS_NEEDED: Final = "press_needed"

# The key is there and holds null; a discarded job's emptied input (``jobs.discard``) has no key.
_BEGUN = text(
    "SELECT 1 FROM jobs WHERE owner_id = :owner_id AND class_id = :class_id "
    "AND kind = 'interpret_request' "
    "AND jsonb_typeof(input -> 'mowl_connection_id') = 'null' LIMIT 1"
)


async def begun_without_mowl(db: AsyncSession, owner_id: UUID, class_id: UUID) -> bool:
    found = await db.execute(_BEGUN, {"owner_id": owner_id, "class_id": class_id})
    return found.first() is not None


async def current_mowl(db: AsyncSession, ctx: UserContext) -> UUID | None:
    """The user's MOWL connection if it works now. One that must be made again is none here: the
    design would fail on it, and a failed first design discards its class (ADR 0039)."""
    connection = ctx.connection("mowl")
    info = None if connection is None else await connections.find_in(db, ctx, connection)
    return connection if info is not None and info.status == "connected" else None


def read_without_mowl(job_input: Any) -> bool:
    """Whether this reading's stored input names no connection."""
    return isinstance(job_input, dict) and lacks(job_input)  # pyright: ignore[reportUnknownArgumentType]


# "my playlist", "spellistan", "min tisdagsmix", 'mixen "X"'. Not "a mix of climbs and sprints": a
# mix counts only as the writer's own or with a name after it.
_OWN = re.compile(
    r"""\b(?:play\s?lists?|spellist\w*|spillelist\w*|afspilningslist\w*)\b
    |\b(?:my|our|min|mina|mitt|mit|mine|vår|vores)\s+(?:[\w'-]+\s+){0,3}[\w'-]*mix(?:en|et|es)?\b
    |\bmix(?:en|et)?\s+["“”«»']""",
    re.IGNORECASE | re.VERBOSE,
)


def names_own_music(request: str) -> bool:
    """Whether the words seem to name a playlist or a mix of the instructor's. Only decides whether
    one sentence is shown: nothing is read, matched or chosen from it."""
    return _OWN.search(request) is not None
