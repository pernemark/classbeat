"""external_operations: which rows are a pool write's own MOWL attach (ADR 0006, #1549)

Revision ID: 0084_per_write_attach
Revises: 0083_song_budget_analysis_start
Create Date: 2026-12-22

``per_write_attach`` is true exactly for a ``mowl_attach_spotify_playlist`` row under the per-write
key ``spotify:<22 id characters>:<16 hex>`` (``operations.attach``, ADR 0006 amendment of
2026-11-26) and false for every other row, a plain ``spotify:<id>`` attach included. This is the
**one definition** of the pattern in SQL: ``operations.user`` hides these rows from their user by
it and ``admin.jobs`` leaves them out of the uncertain list. ``classbeat_maint`` may read this
boolean and never the key (``docker/postgres/maint/30-maint.sql``, guard 11).

``GENERATED ALWAYS ... STORED``: the database computes it for old and new rows and nothing can
write it. Both inputs are ``NOT NULL`` and the operators immutable, so it is never null. The
owner RLS and the app and queue roles' table-level grants cover the new column; maint's column grant
comes from ``30-maint.sql``, which ``db-functions`` runs after the migrations.

**Lock:** adding a stored generated column rewrites the table under ``ACCESS EXCLUSIVE``, so reads
and writes of ``external_operations`` wait for it. The table holds a few rows per class, so this
is short. The downgrade drops the column (and maint's grant on it with it), with no rewrite.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0084_per_write_attach"
down_revision: str | Sequence[str] | None = "0083_song_budget_analysis_start"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "public.external_operations"
PER_WRITE_ATTACH = (
    "kind = 'mowl_attach_spotify_playlist' "
    "AND idempotency_key ~ '^spotify:[0-9A-Za-z]{22}:[0-9a-f]{16}$'"
)


def upgrade() -> None:
    op.execute(
        f"ALTER TABLE {TABLE} ADD COLUMN per_write_attach boolean NOT NULL "
        f"GENERATED ALWAYS AS ({PER_WRITE_ATTACH}) STORED"
    )


def downgrade() -> None:
    op.execute(f"ALTER TABLE {TABLE} DROP COLUMN per_write_attach")
