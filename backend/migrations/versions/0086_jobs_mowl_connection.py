"""jobs: a job without a MOWL connection is one of three (ADR 0043 section 6, #1664)

Revision ID: 0086_jobs_mowl_connection
Revises: 0085_song_timed_event
Create Date: 2026-12-25

``jobs_mowl_connection`` is the database's copy of ``classbeat.jobs.without_mowl_policy``. A row passes when

- its input names a connection (a string), or
- it is ``interpret_request``, ``design_draft`` in mode ``sketch`` or ``revise_draft`` with
  ``sketch_base`` true, or
- its input has no such field at all and its kind is none of those that have one (``NEEDS``). An
  input model with the field always writes it, so a new kind that forgets the connection writes
  null and is refused with no change here, or
- it is a discarded first creation: ``jobs.discard`` empties the input of a failed or cancelled job
  when it removes its class (``discarded_class_id``). These are the only rows without a connection
  in a filled table, since every one of the kinds in ``NEEDS`` has required it since it was added.

Every part is true or false, never null: a check that is null passes.

**Lock:** the check is added ``NOT VALID`` (``ACCESS EXCLUSIVE`` for a moment, no row read) and that is
committed. ``VALIDATE`` then reads the old rows under ``SHARE UPDATE EXCLUSIVE``, so jobs are read and
written meanwhile. The migrations run in one transaction, hence the autocommit block. If a row
breaks the rule, ``VALIDATE`` fails and the upgrade stops there: new rows are already checked, the version stays
0085, and the upgrade can be run again (the check is dropped first if it exists).

**Order of deployment:** this first (as always), then either process. An older web or worker writes
and updates only rows that name a connection. An older **worker** that claims a job without one
cannot parse its input: the job ends ``invalid_input`` before any model call, and its credit is
released. The downgrade drops the check and changes no row.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0086_jobs_mowl_connection"
down_revision: str | Sequence[str] | None = "0085_song_timed_event"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NAME = "jobs_mowl_connection"
NEEDS = (
    "'interpret_request', 'design_draft', 'revise_draft', 'refit_draft', 'design_with_songs', "
    "'revise_songs', 'save_workout', 'update_workout', 'swedebeat_verify_mix'"
)
CHECK = (
    "coalesce(jsonb_typeof(input -> 'mowl_connection_id'), '') = 'string' "
    "OR kind = 'interpret_request' "
    "OR (kind = 'design_draft' AND coalesce(input ->> 'mode', '') = 'sketch') "
    "OR (kind = 'revise_draft' AND coalesce(input -> 'sketch_base', 'null'::jsonb) = 'true'::jsonb) "
    f"OR (NOT input ? 'mowl_connection_id' AND kind NOT IN ({NEEDS})) "
    "OR (discarded_class_id IS NOT NULL AND input = '{}'::jsonb)"
)


def upgrade() -> None:
    op.execute(f"ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS {NAME}")
    op.execute(f"ALTER TABLE public.jobs ADD CONSTRAINT {NAME} CHECK ({CHECK}) NOT VALID")
    with op.get_context().autocommit_block():
        op.execute(f"ALTER TABLE public.jobs VALIDATE CONSTRAINT {NAME}")


def downgrade() -> None:
    op.execute(f"ALTER TABLE public.jobs DROP CONSTRAINT {NAME}")
