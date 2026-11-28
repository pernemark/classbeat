"""The chosen list while its songs are replaced (``pick_analyse``; ADR 0040 amendment "spotdown is
the only analysis path", items 4 and 5; SD-P6 stage B, #1303, #1354).

A song is replaced **alone** by a spare of its role (``song_refine_calc.spare_for``; no model call)
for one of two reasons: its analysis is missing (the reason code) or it does not fit its slot
(``track_fit_policy`` reasons). The spare is analysed in the next round. The record keeps the
original as it was chosen (what an undo needs) and the first reasons.
"""

from collections.abc import Mapping, Sequence
from typing import Final

from classbeat.agent.choose_songs import ChosenSong
from classbeat.agent.songs import PoolTrack
from classbeat.jobs import JobFailure
from classbeat.songs.pick_analyse_batch import Want
from classbeat.songs.pick_match import MatchedPool
from classbeat.spotdown.song_analysis_record_model import UNTIMED, RefineSwap, SongOutcome, untimed
from classbeat.spotdown.song_refine_calc import Slot, spare_for
from classbeat.spotdown.track_fit_policy import Fit

FITS = Fit(True, ())
ANALYSED: Final = frozenset({"timing", "spare"})  # the uses whose sources are analysed


def slot_of(song: ChosenSong | PoolTrack) -> Slot:
    return Slot(song.spotify_id, song.title, song.artist, song.length_sec)


def want_of(
    matched: MatchedPool, song: ChosenSong, position: int, *, fixed: bool = False
) -> Want | None:
    """The song's analysis request, or ``None``. ``song.new`` (or ``fixed``: a song of the user's
    own playlist or a composer's pinned song, matched by stage A although not new) and
    ``use`` ``timing`` or ``spare`` (an ``uncertain`` match with a source, #1577) are defence in
    depth: a kept song is never matched (stage A leaves it out of the pool), and only those uses
    carry sources; ``test_a_replace_analyses_only_its_new_song`` runs a replace."""
    match = matched.matches.get(song.spotify_id)
    if not (song.new or fixed) or match is None or match.use not in ANALYSED or not match.sources:
        return None
    explicit = matched.explicit_of(song.spotify_id)
    return Want(position, song.spotify_id, match.sources, float(song.length_sec), explicit)


class Refine:
    """The list while it is refined. A ``fixed`` position (the user's own song, a pinned one) is
    analysed but never replaced: missing, it has no spare (accepted untimed, within the bound of
    ``song_untimed_policy``; the #1577 amendment, item 4); unsuitable, it is accepted with a
    warning.

    A **refinement** swap (``refit=True``) remembers what it swapped out: the analysed song, its
    outcome and the slot's swap record before it (``refits``). When that spare then comes back
    missing, ``restore`` puts them back, accepted with a warning: the slot had a timed song, so it
    is not missing (no further spare, no search, never untimed; ADR 0040, the #1577 amendment, item
    4.2). A swap because a song was missing remembers nothing: its original had no timing."""

    def __init__(
        self,
        matched: MatchedPool,
        pool: Mapping[str, PoolTrack],
        songs: list[ChosenSong],
        fixed: frozenset[int] = frozenset(),
    ) -> None:
        self.matched, self.pool, self.songs, self.fixed = matched, pool, songs, fixed
        self.outcomes: dict[int, SongOutcome] = {}
        self.swaps: dict[int, RefineSwap] = {}
        self.tried: set[str] = {s.spotify_id for s in songs}  # never a spare again
        # What a refinement swap took out of a slot, until its spare has an outcome.
        self.refits: dict[int, tuple[ChosenSong, SongOutcome, RefineSwap | None]] = {}

    def fits(self) -> list[Fit]:
        """Each position's fit; a song warned, or kept (no outcome), fits."""
        out: list[Fit] = []
        for n in range(len(self.songs)):
            o = self.outcomes.get(n)
            fit = None if o is None or o.warning else o.fit
            out.append(FITS if fit is None else fit)
        return out

    def extend(self, matched: MatchedPool, pool: Mapping[str, PoolTrack]) -> None:
        """A replacement search grew the pool (``pick_search``): its spares are eligible now."""
        self.matched, self.pool = matched, pool

    def untime(self, position: int, reason: str) -> None:
        """The song stays in its slot with no timing and a warning (``reason``: why it is
        missing)."""
        self.outcomes[position] = untimed(reason)

    def untimed_count(self) -> int:
        return sum(o.use == UNTIMED for o in self.outcomes.values())

    def settle(self, position: int, outcome: SongOutcome) -> None:
        """The song in the slot has an analysis outcome: a refinement swap there is kept."""
        self.outcomes[position] = outcome
        self.refits.pop(position, None)

    def restore(self, position: int) -> bool:
        """Undo the refinement swap at ``position`` whose spare is missing: the song swapped out,
        its outcome (with a warning) and the slot's swap record as they were. ``False``: the slot
        had no refinement swap pending (its song is missing)."""
        held = self.refits.pop(position, None)
        if held is None:
            return False
        song, o, swap = held
        self.songs[position] = song
        self.outcomes[position] = SongOutcome(o.use, o.analysed, o.fit, warning=True)
        if swap is None:
            self.swaps.pop(position, None)
        else:
            self.swaps[position] = swap
        return True

    def warn(self, position: int) -> None:
        o = self.outcomes[position]
        self.outcomes[position] = SongOutcome(o.use, o.analysed, o.fit, warning=True)

    def replace(
        self,
        position: int,
        round_no: int,
        target_sec: int,
        reasons: Sequence[str],
        *,
        refit: bool = False,
    ) -> Want | None:
        """Swap in a spare and give its ``Want``; ``None``: there is no spare (nothing changed), as
        for a ``fixed`` position. ``refit``: a refinement swap of an analysed song (``restore``)."""
        if position in self.fixed:
            return None
        song = self.songs[position]
        listed = [s.spotify_id for s in self.songs]
        spares = [self.pool[p.spotify_id] for p in self.matched.spares(song.role, listed)
                  if p.spotify_id in self.pool]  # fmt: skip
        pick = spare_for(
            position, [slot_of(s) for s in self.songs], [slot_of(t) for t in spares],
            self.tried, target_sec,
        )  # fmt: skip
        if pick is None:
            return None
        t = spares[pick]
        was = self.swaps.get(position)
        analysed = self.outcomes.get(position)
        if refit and analysed is not None:
            self.refits[position] = (song, analysed, was)
        else:
            self.refits.pop(position, None)
        if was is None:  # the original as it was chosen (what an undo needs)
            self.swaps[position] = RefineSwap(
                song.spotify_id, song.title, song.artist, tuple(reasons), round_no
            )
        else:
            self.swaps[position] = RefineSwap(
                was.original_id, was.title, was.artist, was.reasons, round_no
            )
        new = ChosenSong(t.spotify_id, t.title, t.artist, song.role, t.bpm, t.length_sec, True,
                         t.cover)  # fmt: skip
        self.songs[position] = new
        self.tried.add(t.spotify_id)
        self.outcomes.pop(position, None)
        want = want_of(self.matched, new, position)
        if want is None:  # a spare is a usable candidate: it has a match with sources
            raise JobFailure("internal")
        return want
