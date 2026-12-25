"""The ``song_timed`` events of the analysis stage (ADR 0043 section 7, #1665): how the page learns,
song by song, which songs of the chosen list have a timing. ``{position, of}``, whole numbers only:
the song's place in the list from 1, and the length of the whole list.

- **Who gets one:** an analysed song the moment its timing is known to be usable (``timed``), and,
  when the stage starts, a **kept** song whose timing is carried from its waiting list (``kept``: a
  swap or a "Change songs" analyses only the new songs). A song that is missing or untimed, kept or
  not, never gets one. A change that keeps every song, and phase 2, have no analysis stage and send
  none.
- **At most one for each position and claim:** the stage runs once in a claim, and its one
  ``SongMarks`` tries a position once, whatever comes of it: a replaced song keeps its place's mark,
  and a write whose commit was lost is not made again.
- **Progress never decides the run:** a write that fails is logged by its error type and the run
  goes on without that mark. Two things are not swallowed: a lost lease (``RunStopped("lost")``,
  as a checkpoint's) and ``DatabaseRoleError`` (the worker stops).
- Each write is its own short fenced transaction, closed before the next spotdown call or wait.
"""

import logging
from collections.abc import Iterable

from classbeat.agent import ChosenList
from classbeat.db import DatabaseRoleError
from classbeat.jobs import JobRun
from classbeat.jobs.errors import LeaseLost, RunStopped
from classbeat.songs.seed import Seeded
from classbeat.spotdown.song_analysis_record_model import analysis_record, timing_marks
from classbeat.spotdown.song_carry_calc import with_kept

logger = logging.getLogger(__name__)

KIND = "song_timed"


def kept_timed(seeded: Seeded, chosen: ChosenList) -> list[int]:
    """The positions of the kept songs whose carried entry is a timing, by the rule that carries
    it (``song_carry_calc``); a kept song that is untimed is not one."""
    kept = [(k.slot, k.spotify_id) for k in seeded.kept]
    listed = [(s.spotify_id, s.new) for s in chosen.songs]
    carried = with_kept(analysis_record({}, {}, rounds=0), seeded.provenance, kept, listed)
    return [position for position, _, _ in timing_marks(carried)]


class SongMarks:
    """One analysis stage's marks; positions are the list's, from 0."""

    def __init__(self, run: JobRun, of: int) -> None:
        self.run, self.of = run, of
        self.tried: set[int] = set()

    async def kept(self, seeded: Seeded | None, chosen: ChosenList) -> None:
        if seeded is None:
            return
        try:
            positions = kept_timed(seeded, chosen)
        except Exception as exc:  # ``pick_analyse.kept_timing`` judges the same data after this
            self._not_written(exc)
            return
        await self._write(positions)

    async def timed(self, position: int) -> None:
        await self._write([position])

    async def _write(self, positions: Iterable[int]) -> None:
        new = sorted(set(positions) - self.tried)
        if not new:
            return
        self.tried.update(new)  # before the write: a position is never tried twice
        try:
            async with self.run.fenced() as fs:
                for position in new:
                    await fs.event(KIND, {"position": position + 1, "of": self.of})
        except LeaseLost:
            raise RunStopped("lost") from None
        except DatabaseRoleError:
            raise
        except Exception as exc:
            self._not_written(exc)

    def _not_written(self, exc: Exception) -> None:
        logger.warning(
            "song mark not written",
            extra={"job_id": str(self.run.lease.job_id), "error_type": type(exc).__name__},
        )
