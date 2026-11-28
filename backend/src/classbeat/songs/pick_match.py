"""The spotdown match stage of a Spotify song pick (ADR 0040 amendment "spotdown is the only
analysis path", plan sections 1 and 6; SD-P6 stage A, #1303, #1354), between the ``pick_pool``
stage and the pool write, inside the ``pool_search`` stage. **Nothing is downloaded or analysed**:
``POST /v2/match`` gets each candidate's metadata (title, artists, duration; ``client_ref`` an index
of the batch, never a Spotify id) and answers a status, a recording-match confidence and up to 2
alternates. It always runs: there is no switch and no fallback to MOWL's sections.

1. The job's budget row (``pick_match_budget``): an earlier run of this attempt that found spotdown
   unavailable ends ``analysis_unavailable`` at once.
2. ``/v2/match`` per batch of at most 50 (``pick_match_batch``: the retry, the ``rate_limited``
   waits inside the attempt's budget, the ``Idempotency-Key``s, the outage rule).
3. Spares first, then replacement rounds (``song_swap_calc``): while the ``timing`` candidates are
   below the spare margin (the #1577 amendment, item 1), the song agent
   (``pick_round.agent_round``: a ``pick_pool`` stage for the missing roles) finds new ones, which
   are matched again; at most
   ``MAX_ROUNDS`` rounds; each swap is recorded.
4. The pool playlist then holds the usable candidates only (``MatchedPool.eligible``: ``timing``
   and ``spare``); the missing ones are left out. Too few to fill the list after the rounds:
   ``analysis_failed``.

**Outcomes** (item 4 of the amendment): spotdown unreachable, a provider outage, a wait that does
not fit the budget -> ``analysis_unavailable`` (``pick_unavailable``); any other error is
``internal`` and is not swallowed (a ``ValueError`` in the record included). Only counts and codes
are logged: never a title, a source, a ref or a key.

**The seam of the later stages** (analysis, refinement): ``MatchedPool.matches`` (a candidate's
``TrackMatch``, its sources in memory), ``MatchedPool.spares`` (the ranked spares of a slot),
``pick_round.agent_round`` and ``MatchedPool.extended`` (the analysis stage's replacement search,
``pick_search``) and the job's budget (``pick_match_budget``).

The log line carries counts only: the candidates, the missing ones, ``missing_by_status`` (their
match statuses counted), ``spares`` (the pool's usable candidates by use) and the rounds.
"""

import logging
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from classbeat.agent import (
    AgentConfig,
    PickPlan,
    PoolResult,
    SearchRegistry,
    StageOutcome,
)
from classbeat.agent.pick_pool import PoolPick
from classbeat.agent.provider import ModelProvider
from classbeat.agent.registry import Entry
from classbeat.agent.schemas import MAX_POOL, MAX_SONGS
from classbeat.jobs import JobFailure, JobRun
from classbeat.songs import pick_match_budget as budget
from classbeat.songs.pick_match_batch import Session, match_picks
from classbeat.songs.pick_round import Found, agent_round, candidate_of
from classbeat.spotdown import outage_policy
from classbeat.spotdown import song_match_policy as policy
from classbeat.spotdown.client import SpotdownClient
from classbeat.spotdown.song_match_policy import TrackMatch
from classbeat.spotdown.song_match_record_model import match_record
from classbeat.spotdown.song_swap_calc import (
    Candidate,
    Swap,
    fills,
    pair_swaps,
    ranked_spares,
    short,
    to_replace,
    usable,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class MatchedPool:
    """What the pick goes on with."""

    eligible: tuple[PoolPick, ...]  # the pool playlist's tracks and the choose stage's candidates
    matches: Mapping[str, TrackMatch] = field(default_factory=lambda: {}, repr=False)
    candidates: Mapping[str, Candidate] = field(default_factory=lambda: {}, repr=False)
    swaps: Mapping[str, Swap] = field(default_factory=lambda: {}, repr=False)
    rounds: int = 0
    missing: int = 0  # the pool's candidates that were left out
    runs: tuple[StageOutcome, ...] = ()  # the replacement rounds' stage runs

    @property
    def playlist(self) -> tuple[PoolPick, ...]:
        return self.eligible

    def explicit_of(self, spotify_id: str) -> bool | None:
        """Spotify's explicit flag of a candidate (report only, #1340); ``None``: unknown."""
        return next((p.explicit for p in self.playlist if p.spotify_id == spotify_id), None)

    def spares(self, role: str, listed: Sequence[str]) -> list[PoolPick]:
        """The ranked spares of a slot of ``role`` (``listed``: the list's Spotify ids)."""
        by_id = {p.spotify_id: p for p in self.eligible}
        found = [self.candidates[p.spotify_id] for p in self.eligible]
        return [by_id[c.spotify_id] for c in ranked_spares(found, set(listed), role)]

    def extended(self, found: Found) -> "MatchedPool":
        """This pool with a replacement search's usable new picks (``pick_search``), at most
        ``MAX_POOL`` in all, and its stage run."""
        room = max(MAX_POOL - len(self.eligible), 0)
        fresh = found.fresh[:room]
        made = {c.spotify_id: c for c in found.made}
        return MatchedPool(
            eligible=(*self.eligible, *fresh),
            matches={**self.matches, **found.matches},
            candidates={**self.candidates, **{p.spotify_id: made[p.spotify_id] for p in fresh}},
            swaps=self.swaps,
            rounds=self.rounds,
            missing=self.missing,
            runs=(*self.runs, found.outcome),
        )

    def searched(self, found: Found) -> "MatchedPool":
        """This pool with a replacement search's matches and stage run, but none of its picks
        (it found nothing usable, or the pool is full): a later search never asks them again."""
        return MatchedPool(
            eligible=self.eligible,
            matches={**self.matches, **found.matches},
            candidates=self.candidates,
            swaps=self.swaps,
            rounds=self.rounds,
            missing=self.missing,
            runs=(*self.runs, found.outcome),
        )

    def counts(self) -> dict[str, dict[str, int]]:
        """``missing_by_status`` and ``spares`` (by use) for the log: codes and counts only."""
        missing = Counter(m.status for m in self.matches.values() if m.use == "missing")
        uses = Counter(self.candidates[p.spotify_id].use for p in self.eligible
                       if p.spotify_id in self.candidates)  # fmt: skip
        return {"missing_by_status": dict(sorted(missing.items())), "spares": dict(uses)}

    def record(self, listed: Sequence[str]) -> dict[str, Any]:
        """The provenance record (``song_match_record_model``). An error in it is not swallowed."""
        return match_record(
            listed,
            self.matches,
            self.swaps,
            rounds=self.rounds,
            candidates=len(self.matches),
            missing=self.missing,
        )


@dataclass
class _Rounds:
    """The replacement rounds' state."""

    found: list[Candidate]
    missing: list[Candidate]
    seen: set[str]
    fresh: list[PoolPick] = field(default_factory=lambda: [])
    swaps: dict[str, Swap] = field(default_factory=lambda: {})
    rounds: int = 0


async def _round(
    session: Session,
    state: _Rounds,
    plan: PickPlan,
    stage: tuple[ModelProvider, Any, AgentConfig],
    matches: dict[str, TrackMatch],
    entries: dict[str, Entry],
    runs: list[StageOutcome],
) -> None:
    """One replacement round: the song agent's new candidates for the missing ones it needs."""
    state.rounds += 1
    wanted = to_replace(state.missing, state.found, plan.slots, plan.required_roles())[:MAX_SONGS]
    if not wanted:
        return
    found = await agent_round(
        session, plan, [c.role for c in wanted], stage, state.seen, state.rounds
    )
    runs.append(found.outcome)
    if not found.picks:
        return
    matches |= found.matches
    entries |= found.entries
    paired, left = pair_swaps(wanted, found.made, state.rounds)
    state.missing = left + [c for c in state.missing if c not in wanted]
    state.swaps |= paired
    state.found += [c for c in found.made if usable(c)]
    state.fresh += found.fresh


async def _match(
    run: JobRun,
    plan: PickPlan,
    pool: PoolResult,
    registry: SearchRegistry,
    stage: tuple[ModelProvider, Any, AgentConfig],
    runs: list[StageOutcome],
    exclude: frozenset[str],
    matches: dict[str, TrackMatch],
) -> MatchedPool:
    spent, unavailable = await budget.open(run)
    if unavailable:
        raise JobFailure(outage_policy.UNAVAILABLE)  # an earlier run of this attempt found it
    session = Session(run, SpotdownClient(), spent)
    entries = {e.spotify_id: e for e in registry.entries()}
    matches |= await match_picks(session, pool.picks, entries, 0)
    made = [candidate_of(p, entries[p.spotify_id], matches[p.spotify_id]) for p in pool.picks]
    state = _Rounds(
        [c for c in made if usable(c)],
        [c for c in made if not usable(c)],
        {p.spotify_id for p in pool.picks} | {k.spotify_id for k in plan.kept} | exclude,
    )
    while (
        state.missing
        and state.rounds < policy.MAX_ROUNDS
        and short(state.found, plan.slots, plan.required_roles())
    ):
        await _round(session, state, plan, stage, matches, entries, runs)
    if state.missing and not fills(state.found, plan.slots, plan.required_roles()):
        raise JobFailure(outage_policy.FAILED)  # too few usable songs after the spares and rounds
    missing_ids = {c.spotify_id for c in made if not usable(c)}
    eligible = [p for p in pool.picks if p.spotify_id not in missing_ids] + state.fresh
    candidates = {c.spotify_id: c for c in [*made, *state.found]}
    return MatchedPool(
        eligible=tuple(eligible[:MAX_POOL]),
        matches=matches,
        candidates=candidates,
        swaps=state.swaps,
        rounds=state.rounds,
        missing=len(missing_ids),
        runs=tuple(runs),
    )


async def match_pool(
    run: JobRun,
    plan: PickPlan,
    pool: PoolResult,
    registry: SearchRegistry,
    stage: tuple[ModelProvider, Any, AgentConfig],
    exclude: frozenset[str] = frozenset(),
) -> MatchedPool:
    """The pool the pick goes on with (``stage``: the song agent's provider, searcher and
    limits, for a replacement round). ``exclude``: songs a replacement round never adds (a
    composer swap's songs taken out). ``JobFailure`` for every ending but a usable pool."""
    runs: list[StageOutcome] = []
    matches: dict[str, TrackMatch] = {}
    try:
        matched = await _match(run, plan, pool, registry, stage, runs, exclude, matches)
    except JobFailure as failure:
        if failure.category in (outage_policy.FAILED, outage_policy.UNAVAILABLE):
            uses = Counter(m.use for m in matches.values() if m.use != "missing")
            missing = Counter(m.status for m in matches.values() if m.use == "missing")
            logger.info(
                "spotdown song match ended",
                extra={
                    "job_id": str(run.lease.job_id),
                    "stage": "match",
                    "category": failure.category,
                    "candidates": len(matches),
                    "missing_by_status": dict(sorted(missing.items())),
                    "spares": dict(sorted(uses.items())),
                    "rounds": len(runs),
                },
            )
        raise
    logger.info(
        "spotdown song match",
        extra={
            "job_id": str(run.lease.job_id),
            "candidates": len(matched.matches),
            "missing": matched.missing,
            **matched.counts(),
            "rounds": matched.rounds,
        },
    )
    return matched
