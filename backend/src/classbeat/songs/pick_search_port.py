"""The replacement search seam of the analysis stage (ADR 0040, the #1577 amendment, item 4.1):
what ``pick_analyse.analyse_list`` asks of a search and what it gets back. Only a pick from a
brief has one (``pick_search.PoolSearch``); the composer and a list from the user's own playlist
pass ``None``: their pool is the user's."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Protocol

from classbeat.agent.songs import PoolTrack
from classbeat.songs.pick_match import MatchedPool
from classbeat.songs.pick_match_batch import Session


@dataclass(frozen=True)
class Searched:
    """What a replacement search found: the grown pool and its tracks as MOWL analysed them."""

    matched: MatchedPool
    pool: Mapping[str, PoolTrack] = field(repr=False)


class Search(Protocol):
    """A replacement search for slots of ``roles`` in round ``round_no``; ``None`` when it found
    no usable song (nothing was written)."""

    async def __call__(
        self, session: Session, roles: Sequence[str], round_no: int
    ) -> Searched | None: ...
