"""job_events: the ``song_timed`` kind (ADR 0043 section 7, #1665)

Revision ID: 0085_song_timed_event
Revises: 0084_per_write_attach
Create Date: 2026-12-24

``job_events_kind`` (migration 0004) also allows ``song_timed``, whose payload is two whole numbers
(``classbeat.jobs.events.SongTimed``). Deployed before the worker that writes it, as every migration
is; a worker of the version before it writes the old kinds, which the wider check still allows.

**Lock:** the constraint is dropped and added again, which reads ``job_events`` once under
``ACCESS EXCLUSIVE``: no row is rewritten.

The downgrade deletes the ``song_timed`` rows, which the narrower check would refuse. They are
progress only: nothing is computed from them, and a gap in ``seq`` is already allowed for by the
stream (it asks for the events after a number).
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0085_song_timed_event"
down_revision: str | Sequence[str] | None = "0084_per_write_attach"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "public.job_events"
OLD_KINDS = (
    "'queued', 'claimed', 'stage_started', 'tool_called', 'revision_created', "
    "'waiting_for_approval', 'approved', 'retry_scheduled', 'cancel_requested', 'cancelled', "
    "'completed', 'failed', 'expired', 'requeued', 'external_operation'"
)
KINDS = f"{OLD_KINDS}, 'song_timed'"


def _allow(kinds: str) -> None:
    op.execute(f"ALTER TABLE {TABLE} DROP CONSTRAINT job_events_kind")
    op.execute(f"ALTER TABLE {TABLE} ADD CONSTRAINT job_events_kind CHECK (kind IN ({kinds}))")


def upgrade() -> None:
    _allow(KINDS)


def downgrade() -> None:
    # The owner is exempt from row security while it is not forced (as in 0021): with it, the
    # append-only policy ``events_no_delete`` would hide every row from the DELETE.
    op.execute(f"ALTER TABLE {TABLE} NO FORCE ROW LEVEL SECURITY")
    op.execute(f"DELETE FROM {TABLE} WHERE kind = 'song_timed'")
    op.execute(f"ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY")
    _allow(OLD_KINDS)
