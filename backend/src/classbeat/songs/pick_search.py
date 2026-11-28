"""The replacement search of a Spotify pick from a brief (ADR 0040, the #1577 amendment, item 4.1),
the ``Search`` that ``pick`` gives the analysis stage (``pick_analyse.analyse_list``): a slot whose
song is missing and has no spare gets new candidates before it is accepted untimed.

1. ``pick_round.agent_round``: the song agent's replacement round of the match stage (a
   ``pick_pool`` stage in replace mode for the roles of those slots) and ``/v2/match`` of its new
   candidates (never one the job matched before, nor a kept song), on the analysis stage's session
   (its budget and attempt cap). Its stage run joins the list's provenance (``MatchedPool.runs``).
2. The usable new candidates (``timing`` and ``spare``) are appended to the pool playlist
   (``pool_write.write_pool_playlist``: ``write_pool``, the owner and consent checks of its
   decide step included, then the MOWL attach of that write). The write's key is the list's own
   (``playlists.pool_keys``: ``<job_id>:pool:<h16>`` of these ids), so it is a new idempotent write
   that never replays or clobbers the first one, and a retried run reconciles it as any pool write.
3. ``load_music`` with its sync wait: MOWL's analysis of the grown playlist, so a new song has
   MOWL's frame like every other. The new ``MusicStep`` replaces the old one, which is closed;
   ``step`` is the one current at the end (``pick`` stores the list with its generation and checks
   it again, ``still_current``).

Nothing usable (or the pool already at ``MAX_POOL``): ``None`` and nothing is written. Every
failure (spotdown, the model, the write, MOWL) ends the job as at the match stage and is not
swallowed. Only counts are logged, by the caller.
"""

from collections.abc import Sequence
from dataclasses import replace
from typing import Any, Final

from classbeat.agent import AgentConfig, PickPlan
from classbeat.agent.provider import ModelProvider
from classbeat.connections import OpenConnection
from classbeat.crypto.keks import KeyRing
from classbeat.design.music import MusicStep, load_music
from classbeat.jobs import JobRun
from classbeat.songs.config import SongConfig
from classbeat.songs.inputs import SongJob
from classbeat.songs.pick_analyse import pool_of
from classbeat.songs.pick_match import MatchedPool
from classbeat.songs.pick_match_batch import Session
from classbeat.songs.pick_round import agent_round
from classbeat.songs.pick_search_port import Searched
from classbeat.songs.pool_write import write_pool_playlist

# The match keys of a search's ``/v2/match`` (``pick_match_batch._key``'s round) are apart from
# the match stage's rounds (0 to ``MAX_ROUNDS``).
SEARCH_ROUNDS: Final = 100


class PoolSearch:
    """The search of one pick (module docstring); ``step`` and ``matched`` are the current ones."""

    def __init__(
        self,
        run: JobRun,
        keyring: KeyRing,
        spotify: OpenConnection,
        given: SongJob,
        plan: PickPlan,
        stage: tuple[ModelProvider, Any, AgentConfig],
        config: SongConfig,
        step: MusicStep,
        matched: MatchedPool,
    ) -> None:
        self.run, self.keyring, self.spotify, self.given = run, keyring, spotify, given
        self.plan, self.stage, self.config = plan, stage, config
        self.step, self.matched = step, matched

    async def __call__(
        self, session: Session, roles: Sequence[str], round_no: int
    ) -> Searched | None:
        seen = set(self.matched.matches) | {k.spotify_id for k in self.plan.kept}
        found = await agent_round(
            session, self.plan, roles, self.stage, seen, SEARCH_ROUNDS + round_no
        )
        grown = self.matched.extended(found)
        if len(grown.eligible) == len(self.matched.eligible):  # nothing usable, or no room
            self.matched = replace(self.matched, runs=grown.runs, matches=grown.matches)
            return None
        track_ids = tuple(p.spotify_id for p in grown.playlist)
        playlist_id, wrapper = await write_pool_playlist(
            self.run, self.keyring, self.spotify, self.given, track_ids
        )
        await self.run.stage("pool_analyse")
        step = await load_music(
            self.run,
            self.keyring,
            playlist_id,
            connection_id=self.given.mowl_connection_id,
            expect=track_ids,
            sync_wait_seconds=self.config.sync_wait_seconds,
            attached=wrapper,
        )
        old, self.step, self.matched = self.step, step, grown
        old.close()
        await self.run.stage("choose")
        return Searched(grown, pool_of(grown, step.data.analysis["map"]))
