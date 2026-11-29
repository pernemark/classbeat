"""Spares and replacement rounds of a Spotify song pick's match stage (ADR 0036 section 3 rules,
ADR 0040 section 2 step 3 and its #1577 amendment, items 1 and 2; SD-P6 stage A, #1303). Pure: no
I/O.

- **A candidate** (``Candidate``) is a pool pick with its match's ``use``
  (``song_match_policy``): a ``missing`` candidate is not used; a ``timing`` or a ``spare``
  (``uncertain`` with a source) one is **usable**: it is in the pool playlist and may fill a slot.
- **The spare margin** (``short``): a replacement round runs while the ``timing`` candidates
  (a ``spare`` does not count) are fewer than ``slots + max(3, ceil(0.3 * slots))`` (14 slots: 19)
  or, for a role of ``PickPlan.required_roles`` (``need``: two per slot), fewer than one per slot
  of that role plus one. A missing candidate is otherwise simply left out: no model call. The
  round asks the song agent for the missing candidates the margin needs (``to_replace``: never
  more than the shortfall), at most ``song_match_policy.MAX_ROUNDS`` rounds.
- **After the rounds** (``fills``): a pool below the margin goes on as long as its usable
  candidates can still fill the list (``slots`` songs, one per slot of every required role); only
  below that is it ``analysis_failed``.
- **Swaps** (``pair_swaps``): each replaced original, in order, takes the first unpaired usable
  fresh candidate of its role. The record (``Swap``) names the original as it was wanted (its
  Spotify id, title and artist, which an undo needs), the reason (its match status or an
  analysis reason) and the round.
- **The ranked spares of a slot** (``ranked_spares``, the seam of the analysis and refinement
  stages): the usable candidates of the role that are not in the list, ``timing`` before
  ``spare``, then by recording-match confidence, then in pool order.
"""

import math
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Final

from classbeat.spotdown.song_match_policy import Use


@dataclass(frozen=True, slots=True)
class Candidate:
    spotify_id: str = field(repr=False)
    role: str
    title: str = field(repr=False)
    artist: str = field(repr=False)
    use: Use
    status: str  # the final match status
    confidence: float | None = None


@dataclass(frozen=True, slots=True)
class Swap:
    original_id: str = field(repr=False)
    title: str = field(repr=False)
    artist: str = field(repr=False)
    reason: str  # why the original was missing (a match status or an analysis reason)
    round: int


MARGIN_MIN: Final = 3  # at least this many timing candidates over the slots
MARGIN_SHARE: Final = 0.3  # or this share of the slots, rounded up, whichever is more
ROLE_MARGIN: Final = 1  # timing candidates of a required role over its slots


def usable(candidate: Candidate) -> bool:
    return candidate.use != "missing"


def timed(candidate: Candidate) -> bool:
    """A ``timing`` candidate: the only kind the spare margin counts."""
    return candidate.use == "timing"


def margin(slots: int) -> int:
    """The ``timing`` candidates the pool should hold: ``slots`` and the spare margin."""
    return slots + max(MARGIN_MIN, math.ceil(MARGIN_SHARE * slots))


def _role_slots(wanted: int) -> int:
    return max(1, wanted // 2)  # ``need`` is two per slot


def _lacking(
    found: Sequence[Candidate],
    need: Mapping[str, int],
    *,
    spare: int,
    count: Callable[[Candidate], bool] = usable,
) -> dict[str, int]:
    return {
        role: _role_slots(wanted) + spare - sum(c.role == role for c in found if count(c))
        for role, wanted in need.items()
    }


def short(found: Sequence[Candidate], slots: int, need: Mapping[str, int]) -> bool:
    """Whether the ``timing`` candidates are below the spare margin (module docstring)."""
    if sum(timed(c) for c in found) < margin(slots):
        return True
    lacking = _lacking(found, need, spare=ROLE_MARGIN, count=timed)
    return any(left > 0 for left in lacking.values())


def fills(found: Sequence[Candidate], slots: int, need: Mapping[str, int]) -> bool:
    """Whether the usable candidates can still fill the list: the rule after the rounds."""
    if sum(usable(c) for c in found) < slots:
        return False
    return all(left <= 0 for left in _lacking(found, need, spare=0).values())


def to_replace(
    missing: Sequence[Candidate], found: Sequence[Candidate], slots: int, need: Mapping[str, int]
) -> list[Candidate]:
    """The missing candidates a round replaces: first one per slot (and its spare) a role still
    lacks in ``timing`` candidates, then others in order until they could reach the margin."""
    lacking = _lacking(found, need, spare=ROLE_MARGIN, count=timed)
    picked: list[Candidate] = []
    for c in missing:
        if lacking.get(c.role, 0) > 0:
            picked.append(c)
            lacking[c.role] -= 1
    rest = margin(slots) - sum(timed(c) for c in found) - len(picked)
    for c in missing:
        if rest <= 0:
            break
        if c not in picked:
            picked.append(c)
            rest -= 1
    return picked


def pair_swaps(
    originals: Sequence[Candidate], fresh: Sequence[Candidate], round_no: int
) -> tuple[dict[str, Swap], list[Candidate]]:
    """The swaps keyed by the replacement's Spotify id, and the originals left unpaired."""
    swaps: dict[str, Swap] = {}
    left: list[Candidate] = []
    for wanted in originals:
        pick = next(
            (f for f in fresh if f.role == wanted.role and usable(f) and f.spotify_id not in swaps),
            None,
        )
        if pick is None:
            left.append(wanted)
            continue
        swaps[pick.spotify_id] = Swap(
            wanted.spotify_id, wanted.title, wanted.artist, wanted.status, round_no
        )
    return swaps, left


def ranked_spares(
    found: Sequence[Candidate], listed: Collection[str], role: str
) -> list[Candidate]:
    """The spares of a slot of ``role``: usable, not in the list (``listed`` Spotify ids);
    ``timing`` before ``spare``, then by confidence."""
    spares = [c for c in found if usable(c) and c.role == role and c.spotify_id not in listed]
    return sorted(spares, key=lambda c: (c.use != "timing", -(c.confidence or 0.0)))  # stable
