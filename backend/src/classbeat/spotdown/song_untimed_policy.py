"""How many songs of a Spotify list may be accepted with no timing (ADR 0040, the #1577 amendment,
item 4.3). Pure: no I/O.

A song spotdown answered for but could not time, with no spare and no replacement found, stays in
its slot **untimed** (``song_analysis_record_model.untimed``). At most ``max(1, songs // 4)`` of a
list (14 songs: 3) may be; one more is ``analysis_failed``: a list that mostly cannot be timed is
not a class. A list needs at least one timed song as well (a one-song list cannot be all untimed):
a design records which tracks are on spotdown's sections, and a revise reads them again
(``revision_spotdown_model.sections_of``), which needs one.
"""

from typing import Final

SHARE: Final = 4  # at most one untimed song in four


def bound(songs: int) -> int:
    """The most untimed songs a list of ``songs`` may hold."""
    return max(1, songs // SHARE)


def accepts(untimed: int, songs: int) -> bool:
    """Whether a list of ``songs`` with ``untimed`` untimed songs is a class."""
    return untimed <= bound(songs) and untimed < songs
