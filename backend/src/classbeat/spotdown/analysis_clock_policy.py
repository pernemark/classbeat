"""The analysis stage's time bounds of a Spotify song pick (ADR 0040, the #1577 amendment, item 3).
Pure: no I/O.

Only retry pauses and ``rate_limited`` waits are charged to the attempt's ``WAIT_SECONDS``
(``song_match_policy``); the ordinary poll pauses of ``pick_analyse_batch`` are not. They are
bounded instead by:

- **a stall timeout** (``stalled``): a round of analyses in which no song reaches an end (ready,
  or a final failure) for ``STALL_SECONDS`` ends ``analysis_unavailable``; the clock restarts
  whenever any song of the round ends. spotdown's single worker takes about 35 s a song, so a
  slow but moving round of 14 never stalls;
- **an attempt cap** (``over_cap``): ``ATTEMPT_SECONDS`` of wall-clock time since the analysis
  stage's first use in the attempt (``spotdown_song_budgets.analysis_started_at``, the database's
  clock). A poll or a wait that would pass it is not made and the job ends
  ``analysis_unavailable``; a replacement search inside it spends it too.

Both take seconds only: the caller reads its clocks.
"""

from typing import Final

STALL_SECONDS: Final = 300.0
ATTEMPT_SECONDS: Final = 1500.0


def stalled(since_end: float, pause: float) -> bool:
    """Whether waiting ``pause`` more seconds, ``since_end`` seconds after the round's last end
    (or its start), would pass the stall timeout."""
    return max(since_end, 0.0) + max(pause, 0.0) > STALL_SECONDS


def over_cap(elapsed: float, pause: float = 0.0) -> bool:
    """Whether a wait of ``pause`` seconds, ``elapsed`` seconds into the analysis stage of the
    attempt, would pass the attempt cap (``pause`` 0: whether it is passed already)."""
    return max(elapsed, 0.0) + max(pause, 0.0) > ATTEMPT_SECONDS
