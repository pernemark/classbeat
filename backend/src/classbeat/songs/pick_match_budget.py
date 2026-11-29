"""A song job's spotdown match budget (``spotdown_song_budgets``, ADR 0040 section 8; migrations
0066 and 0083; SD-P6 stage A, #1303; the #1577 amendment, item 3): the bounds of section 8 hold
**per class**, over every run of the job, not per run.

- ``open``: in the job's fenced transaction, the job's row (made on its first use of the match)
  with the seconds already waited and whether an earlier run of this attempt found spotdown
  unavailable;
- ``open_analysis``: ``open`` for the analysis stage, which also sets ``analysis_started_at`` on
  its first use in the attempt (the database's clock, ``COALESCE``: set once, so a resumed run
  keeps it) and gives the seconds since then, for the attempt cap (``analysis_clock_policy``);
- ``charge``: add a wait to the job's total **before** it is made (a run stopped during the wait
  has spent it), capped at a day. Only retry pauses and ``rate_limited`` waits are charged; the
  analysis stage's poll pauses are not;
- ``mark_unavailable``: spotdown was unreachable or a provider outage was found: every later run of
  the same attempt ends ``analysis_unavailable`` at once without calling spotdown. The budget,
  the flag and the analysis start are reset per attempt (``classbeat.jobs.spotdown_budget_reset``),
  not here.

Filtered on ``owner_id`` itself as well as through row security, and on the job. Nothing here
logs. The later stages of the Spotify flow (analysis, refinement) share this budget.
"""

from sqlalchemy import text

from classbeat.jobs import JobRun

_OPEN = text(
    "INSERT INTO spotdown_song_budgets (owner_id, job_id) VALUES (:owner_id, :job_id) "
    "ON CONFLICT (owner_id, job_id) DO NOTHING"
)
_READ = text(
    "SELECT spent_seconds, unavailable FROM spotdown_song_budgets "
    "WHERE owner_id = :owner_id AND job_id = :job_id"
)
_START = text(
    "UPDATE spotdown_song_budgets SET analysis_started_at = coalesce(analysis_started_at, now()) "
    "WHERE owner_id = :owner_id AND job_id = :job_id "
    "RETURNING spent_seconds, unavailable, "
    "greatest(extract(epoch FROM now() - analysis_started_at), 0) AS elapsed"
)
_CHARGE = text(
    "UPDATE spotdown_song_budgets SET spent_seconds = least(spent_seconds + :seconds, 86400) "
    "WHERE owner_id = :owner_id AND job_id = :job_id"
)
_UNAVAILABLE = text(
    "UPDATE spotdown_song_budgets SET unavailable = true "
    "WHERE owner_id = :owner_id AND job_id = :job_id"
)


def _params(run: JobRun) -> dict[str, object]:
    return {"owner_id": run.lease.owner_id, "job_id": run.lease.job_id}


async def open(run: JobRun) -> tuple[float, bool]:
    """(seconds waited so far, spotdown found unavailable)."""
    async with run.fenced() as fs:
        await fs.db.execute(_OPEN, _params(run))
        row = (await fs.db.execute(_READ, _params(run))).one()
    return float(row.spent_seconds), bool(row.unavailable)


async def open_analysis(run: JobRun) -> tuple[float, bool, float]:
    """(seconds waited so far, spotdown found unavailable, seconds since the analysis stage's first
    use in this attempt)."""
    async with run.fenced() as fs:
        await fs.db.execute(_OPEN, _params(run))
        row = (await fs.db.execute(_START, _params(run))).one()
    return float(row.spent_seconds), bool(row.unavailable), float(row.elapsed)


async def charge(run: JobRun, seconds: float) -> None:
    if not seconds > 0:
        return
    async with run.fenced() as fs:
        await fs.db.execute(_CHARGE, {**_params(run), "seconds": float(seconds)})


async def mark_unavailable(run: JobRun) -> None:
    async with run.fenced() as fs:
        await fs.db.execute(_UNAVAILABLE, _params(run))
