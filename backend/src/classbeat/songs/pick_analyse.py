"""The spotdown analysis and refinement stage of a Spotify song pick (ADR 0040 amendment "spotdown
is the only analysis path", items 3 to 5, plan section 1 steps 4 and 5, and section 6; SD-P6 stage
B, #1303, #1354), after ``choose_songs`` and before the list is stored, inside the ``choose``
stage. It always runs: there is no switch, no MOWL-sections timing and no fallback.

1. The job's budget row (``pick_match_budget.open_analysis``, the 600 s of retry pauses and
   ``rate_limited`` waits the match stage shares, and the analysis start of the attempt cap): an
   earlier run of this attempt that found spotdown unavailable ends ``analysis_unavailable`` at
   once. The poll pauses are bounded by ``analysis_clock_policy`` (the #1577 amendment, item 3).
2. **Only the selected songs** are analysed: each new song of the list (``pick_analyse_batch``;
   nothing of the pool, no kept song), and each ``fixed`` one (a song of the user's own playlist,
   a composer's pinned song: analysed, never replaced; #1386).
3. Each document (``pick_outcome``): ``timing_class_policy`` decides the class (what is played is
   Spotify's audio: **at best ``approximate``**; MOWL's sections are anchors,
   ``song_anchors_calc``);
   an ``approximate`` one must map and is checked against its slot (``track_fit_policy``). Any
   other end makes the song **missing**. Decided as each song ends, so that a timed one is marked
   for the page at once (``song_marks``, ADR 0043 section 7).
4. **Missing songs** are replaced alone by a spare (``pick_refine``; a ``timing`` one first, then a
   ``spare`` one), analysed in the next round. A slot with no spare (the #1577 amendment, item 4)
   first gets a **replacement search** when the caller gives one (``Search``: a pick from a brief,
   ``pick_search``; the composer and a list from the user's own playlist have none, nor has a
   ``fixed`` song): the song agent's new candidates for those slots' roles, matched, written to the
   pool playlist and read by MOWL; then a spare again. A song still without one, or missing when
   the rounds, the budget or the attempt cap are spent, stays **untimed** in its slot
   (``song_analysis_record_model.untimed``: the reason and a warning, no analysis), as does a
   ``fixed`` song stage A gave no source; more than ``song_untimed_policy.bound`` untimed songs is
   ``analysis_failed``.
5. **Refinement** (``track_fit_policy.plan_round``): at most ``track_fit_policy.MAX_ROUNDS``
   rounds, at most a third of the list per round, the worst first; each unsuitable song is replaced
   alone by a spare. What still does not fit after the last round, or has no spare, is accepted
   with a warning; so is the original when its spare comes back missing (``Refine.restore``: the
   song swapped out and its outcome go back, the swap is dropped, no search runs for it). The
   missing and refinement rounds and the searches share
   ``song_match_policy.MAX_ROUNDS`` rounds in all.
6. The record (``song_analysis_record_model``) goes into the list's provenance.

**Outcomes** (item 4): spotdown unreachable (``pick_unavailable``, the category of its reason), a
provider outage (``provider_outage`` over a round's songs), the budget spent, a stall or the
attempt cap -> ``analysis_unavailable``; too many untimed songs -> ``analysis_failed``; any other
error is ``internal`` and is not swallowed. **The log** (on success and on every
``analysis_failed`` or ``analysis_unavailable`` the stage raises) has counts and codes only: the
stage (``analyse`` or ``search``), the missing reason codes counted, the roles of the slots without
a spare, the spares left per role, the searches made and the untimed songs; never a title, a
source, a ref, a Spotify id or a key.
"""

from collections.abc import Mapping
from typing import Any

from classbeat.agent import ChosenList
from classbeat.agent.songs import PoolTrack, analysed_pool, total_sec
from classbeat.jobs import JobFailure, JobRun
from classbeat.songs import pick_match_budget as budget
from classbeat.songs import pick_unavailable
from classbeat.songs.pick_analyse_batch import Got, Want, analyse_tracks
from classbeat.songs.pick_analyse_log import AnalysisLog, log_done, log_ended
from classbeat.songs.pick_match import MatchedPool
from classbeat.songs.pick_match_batch import Session
from classbeat.songs.pick_outcome import Missing, outcome_of
from classbeat.songs.pick_refine import Refine, want_of
from classbeat.songs.pick_search_port import Search
from classbeat.songs.seed import Seeded
from classbeat.songs.song_marks import SongMarks
from classbeat.spotdown import analysis_clock_policy as clock_policy
from classbeat.spotdown import outage_policy, song_untimed_policy, track_fit_policy
from classbeat.spotdown import song_match_policy as match_policy
from classbeat.spotdown.client import SpotdownClient
from classbeat.spotdown.song_analysis_record_model import (
    SongOutcome,
    analysis_record,
    untimed_positions,
)
from classbeat.spotdown.song_carry_calc import with_kept


def pool_of(matched: MatchedPool, analysis_map: Mapping[str, Any]) -> dict[str, PoolTrack]:
    """The pool's eligible tracks as MOWL analysed them, by Spotify id."""
    covers = {p.spotify_id: p.cover for p in matched.playlist}
    pairs = [(p.spotify_id, p.role) for p in matched.eligible]
    return {t.spotify_id: t for t in analysed_pool(analysis_map, pairs, covers)[0]}


def _bounded(state: Refine) -> None:
    if not song_untimed_policy.accepts(state.untimed_count(), len(state.songs)):
        raise JobFailure(outage_policy.FAILED)  # a list that mostly cannot be timed


def _untimed_reason(matched: MatchedPool, spotify_id: str) -> str:
    match = matched.matches.get(spotify_id)
    return "no_source" if match is None or match.use != "missing" else match.status


async def _missing(
    session: Session,
    state: Refine,
    gone: Mapping[int, str],
    round_no: int,
    target_sec: int,
    search: Search | None,
    log: AnalysisLog,
) -> list[Want]:
    """A spare for each missing song, then a search for the slots without one, then untimed."""
    todo: list[Want] = []
    lacking: dict[int, str] = {}
    for position, reason in gone.items():
        want = state.replace(position, round_no, target_sec, (reason,))
        if want is None:
            lacking[position] = reason
            log.no_spare[state.songs[position].role] += 1
        else:
            todo.append(want)
    searchable = [p for p in lacking if p not in state.fixed]
    if searchable and search is not None:
        log.stage, log.searches = "search", log.searches + 1
        found = await search(session, [state.songs[p].role for p in searchable], round_no)
        log.stage = "analyse"
        if found is not None:
            state.extend(found.matched, found.pool)
            for position in searchable:
                want = state.replace(position, round_no, target_sec, (lacking[position],))
                if want is not None:
                    todo.append(want)
                    del lacking[position]
    for position, reason in lacking.items():
        state.untime(position, reason)
    _bounded(state)
    return todo


def _spent(session: Session) -> bool:
    """The budget or the attempt cap is spent: no new round (missing songs stay untimed)."""
    return session.left() <= 0 or clock_policy.over_cap(session.analysis_elapsed())


async def _analyse(
    run: JobRun,
    matched: MatchedPool,
    analysis_map: Mapping[str, Any],
    chosen: ChosenList,
    fixed: frozenset[int],
    search: Search | None,
    log: AnalysisLog,
    seeded: Seeded | None,
) -> tuple[ChosenList, dict[str, Any], int]:
    spent, unavailable, elapsed = await budget.open_analysis(run)
    if unavailable:
        raise JobFailure(outage_policy.UNAVAILABLE)  # an earlier run of this attempt found it
    session = Session(run, SpotdownClient(), spent)
    session.analysing(elapsed)
    state = Refine(matched, pool_of(matched, analysis_map), list(chosen.songs), fixed)
    log.state = state
    todo = [
        w
        for n, s in enumerate(state.songs)
        if (w := want_of(matched, s, n, fixed=n in fixed)) is not None
    ]
    for position in sorted(fixed - {w.position for w in todo}):  # stage A gave it no source
        reason = _untimed_reason(matched, state.songs[position].spotify_id)
        log.reasons[reason] += 1
        state.untime(position, reason)
    _bounded(state)
    marks = SongMarks(run, len(state.songs))
    await marks.kept(seeded, chosen)
    outcomes: dict[int, SongOutcome | Missing] = {}  # of the songs that ended, this round's last

    async def ended(position: int, got: Got) -> None:
        song = state.songs[position]
        sections = state.pool[song.spotify_id].sections if song.spotify_id in state.pool else ()
        made = outcomes[position] = outcome_of(song, got, sections)
        if not isinstance(made, Missing):
            await marks.timed(position)

    rounds = fit_rounds = 0  # ``rounds``: all (missing, refinement, searches), keys and record
    while True:
        got = await analyse_tracks(session, todo, rounds, ended) if todo else {}
        errors = sum(g.reason == "provider_error" for g in got.values())
        if match_policy.provider_outage(errors, len(todo)):
            raise await pick_unavailable.unavailable(run)
        gone: dict[int, str] = {}
        for position in got:
            made = outcomes[position]
            if not isinstance(made, Missing):
                state.settle(position, made)
                continue
            log.reasons[made.reason] += 1
            if state.restore(position):  # a refinement spare: the original goes back, warned
                log.restored += 1
                continue
            gone[position] = made.reason
        todo = []
        if gone and (rounds >= match_policy.MAX_ROUNDS or _spent(session)):
            for position, reason in gone.items():  # no round left: accepted untimed
                state.untime(position, reason)
            _bounded(state)
        elif gone:
            rounds += 1
            todo = await _missing(session, state, gone, rounds, chosen.target_sec, search, log)
            if todo:
                continue
        done = fit_rounds if rounds < match_policy.MAX_ROUNDS else track_fit_policy.MAX_ROUNDS
        step = track_fit_policy.plan_round(state.fits(), done)
        if step.done:
            for position in step.accept_with_warning:
                state.warn(position)
            break
        fit_rounds += 1
        rounds += 1
        for position in step.replace:
            want = state.replace(
                position, rounds, chosen.target_sec, state.fits()[position].reasons, refit=True
            )
            if want is None:
                state.warn(position)  # no spare: accepted as it is
            else:
                todo.append(want)
    songs = tuple(state.songs)
    total = round(total_sec([s.length_sec for s in songs]))
    c = chosen
    refined = ChosenList(
        songs, total, c.target_sec, c.crossfade_sec, c.mode, c.omitted_no_bpm, c.note
    )
    return refined, analysis_record(state.outcomes, state.swaps, rounds=rounds), len(state.swaps)


ENDINGS = frozenset({outage_policy.FAILED, outage_policy.UNAVAILABLE})


async def analyse_list(
    run: JobRun,
    matched: MatchedPool,
    analysis_map: Mapping[str, Any],
    chosen: ChosenList,
    fixed: frozenset[int] = frozenset(),
    search: Search | None = None,
    seeded: Seeded | None = None,
) -> tuple[ChosenList, dict[str, Any]]:
    """The list to store and its record; ``JobFailure`` for every ending but a usable list.
    ``fixed``: positions analysed although not new and never replaced (``pick_refine.Refine``);
    ``search``: the replacement search of a pick from a brief (``None``: there is none);
    ``seeded``: the list a replace starts from, only for the marks of its kept songs."""
    log = AnalysisLog()
    try:
        refined, record, swaps = await _analyse(
            run, matched, analysis_map, chosen, fixed, search, log, seeded
        )
    except JobFailure as failure:
        if failure.category in ENDINGS:
            log_ended(run, failure.category, log)
        raise
    log_done(run, record, swaps, log)
    return refined, record


def kept_timing(
    record: dict[str, Any], seeded: Seeded | None, chosen: ChosenList
) -> dict[str, Any]:
    """``record`` with each kept song's spotdown entry of the seed list (SD-P6 stage E,
    ``song_carry_calc``; an untimed one too, #1577); ``record`` unchanged when there is no seed.
    The kept untimed songs count to the list's bound (``song_untimed_policy``):
    ``analysis_failed`` over it. An error is not swallowed."""
    if seeded is None:
        return record
    kept = [(k.slot, k.spotify_id) for k in seeded.kept]
    listed = [(s.spotify_id, s.new) for s in chosen.songs]
    carried = with_kept(record, seeded.provenance, kept, listed)
    if not song_untimed_policy.accepts(len(untimed_positions(carried)), len(chosen.songs)):
        raise JobFailure(outage_policy.FAILED)  # a list that mostly cannot be timed
    return carried
