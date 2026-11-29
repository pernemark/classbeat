"""The analysis stage's log lines (``pick_analyse``; ADR 0040 amendment "spotdown is the only
analysis path", item 4, and the #1577 amendment, item 5): counts and codes only, on success and on
every ``analysis_failed`` or ``analysis_unavailable`` the stage raises. Never a title, a source, a
ref, a Spotify id or a key: the reason codes, the roles of the slots without a spare and the spares
left per role are counted by code or role name only."""

import logging
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from classbeat.jobs import JobRun
from classbeat.songs.pick_refine import Refine

logger = logging.getLogger("classbeat.songs.pick_analyse")


@dataclass
class AnalysisLog:
    """What the stage logs, gathered while it runs."""

    stage: str = "analyse"  # ``analyse``, or ``search`` while a replacement search runs
    reasons: Counter[str] = field(default_factory=lambda: Counter[str]())  # missing reasons
    no_spare: Counter[str] = field(default_factory=lambda: Counter[str]())  # roles without one
    searches: int = 0
    restored: int = 0  # refinement swaps undone: the spare missing, the original back
    state: Refine | None = None

    def extra(self) -> dict[str, Any]:
        state = self.state
        left: dict[str, int] = {}
        untimed = 0
        if state is not None:
            listed = [s.spotify_id for s in state.songs]
            for role in sorted({s.role for s in state.songs}):
                spares = state.matched.spares(role, listed)
                left[role] = sum(p.spotify_id not in state.tried for p in spares)
            untimed = state.untimed_count()
        return {
            "stage": self.stage,
            "reasons": dict(sorted(self.reasons.items())),
            "no_spare_roles": dict(sorted(self.no_spare.items())),
            "spares_left": left,
            "searches": self.searches,
            "restored": self.restored,
            "untimed": untimed,
        }


def log_done(run: JobRun, record: Mapping[str, Any], swaps: int, log: AnalysisLog) -> None:
    logger.info(
        "spotdown song analysis",
        extra={
            "job_id": str(run.lease.job_id),
            "analysed": len(record["spotdown_analysis"]["songs"]),
            "swaps": swaps,
            "rounds": record["spotdown_analysis"]["rounds"],
            **log.extra(),
        },
    )


def log_ended(run: JobRun, category: str, log: AnalysisLog) -> None:
    logger.info(
        "spotdown song analysis ended",
        extra={"job_id": str(run.lease.job_id), "category": category, **log.extra()},
    )
