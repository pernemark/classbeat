"""spotdown_song_budgets: when the analysis stage started in the attempt (ADR 0040, #1577)

Revision ID: 0083_song_budget_analysis_start
Revises: 0082_retire_running_flag
Create Date: 2026-11-28

The #1577 amendment of ADR 0040 (item 3) charges only retry pauses and ``rate_limited`` waits to
the attempt's 600 s budget; the analysis stage's ordinary poll pauses are bounded instead by a
stall timeout and an **attempt cap**: wall-clock time since the analysis stage's first use in the
attempt. ``analysis_started_at`` holds that start, the database's clock (``now()``), set once by
the stage (``COALESCE``, ``classbeat.songs.pick_match_budget.open_analysis``) and cleared with the
rest of the budget per attempt (``classbeat.jobs.spotdown_budget_reset``), so a run that resumes the
attempt keeps the clock. NULL until the analysis stage runs: a timestamp, no content. The table's
owner RLS and grants cover the new column (table-level grants, no column grants).

The downgrade drops the column.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0083_song_budget_analysis_start"
down_revision: str | Sequence[str] | None = "0082_retire_running_flag"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "public.spotdown_song_budgets"


def upgrade() -> None:
    op.execute(f"ALTER TABLE {TABLE} ADD COLUMN analysis_started_at timestamptz")


def downgrade() -> None:
    op.execute(f"ALTER TABLE {TABLE} DROP COLUMN analysis_started_at")
