"""The song agent's replacement round of a Spotify pick (ADR 0040 section 2 step 3 and its #1577
amendment, items 1 and 4.1): a ``pick_pool`` stage in replace mode for the roles of some slots,
then ``/v2/match`` of the new candidates it names. The match stage's replacement rounds
(``pick_match``) and the analysis stage's replacement search (``pick_search``) both run it. Only
counts reach a log, by the callers."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from classbeat.agent import (
    AgentConfig,
    JobStageHost,
    PickPlan,
    PoolContext,
    PoolResult,
    SearchRegistry,
    StageOutcome,
    pool_stage,
    run_stage,
)
from classbeat.agent.pick_pool import PoolPick
from classbeat.agent.provider import ModelProvider
from classbeat.agent.registry import Entry
from classbeat.songs.pick_match_batch import Session, match_picks
from classbeat.spotdown.song_match_policy import TrackMatch
from classbeat.spotdown.song_swap_calc import Candidate, usable


def candidate_of(pick: PoolPick, entry: Entry, match: TrackMatch) -> Candidate:
    return Candidate(
        pick.spotify_id, pick.role, entry.title, entry.artist, match.use, match.status,
        match.confidence,
    )  # fmt: skip


@dataclass(frozen=True)
class Found:
    """A replacement round's new candidates (``agent_round``), matched."""

    outcome: StageOutcome  # the song agent's stage run
    picks: tuple[PoolPick, ...] = ()  # the new picks, in the agent's order
    made: tuple[Candidate, ...] = ()  # their candidates, in the same order
    matches: Mapping[str, TrackMatch] = field(default_factory=lambda: {}, repr=False)
    entries: Mapping[str, Entry] = field(default_factory=lambda: {}, repr=False)

    @property
    def fresh(self) -> list[PoolPick]:
        """The usable new picks."""
        return [p for p, c in zip(self.picks, self.made, strict=True) if usable(c)]


async def agent_round(
    session: Session,
    plan: PickPlan,
    roles: Sequence[str],
    stage: tuple[ModelProvider, Any, AgentConfig],
    seen: set[str],
    round_no: int,
) -> Found:
    """The song agent's new candidates for slots of ``roles`` (a ``pick_pool`` stage in replace
    mode), each never ``seen`` before (``seen`` grows by what it names), matched with spotdown
    under ``round_no``'s keys. The match stage's replacement round and the analysis stage's
    replacement search (``pick_search``) both use it."""
    provider, searcher, config = stage
    ctx = PoolContext(PickPlan.build(plan.brief, replace=list(roles)), SearchRegistry(), searcher)
    host = JobStageHost(session.run, "pool_search")
    outcome = await run_stage(host, provider, pool_stage(ctx), ctx.first_message(), config)
    if not isinstance(outcome.output, PoolResult):
        return Found(outcome)
    new = [p for p in outcome.output.picks if p.spotify_id not in seen]
    seen |= {p.spotify_id for p in outcome.output.picks}
    if not new:
        return Found(outcome)
    found_now = {e.spotify_id: e for e in ctx.registry.entries()}
    matched = await match_picks(session, new, found_now, round_no)
    made = [candidate_of(p, found_now[p.spotify_id], matched[p.spotify_id]) for p in new]
    return Found(outcome, tuple(new), tuple(made), matched, found_now)
