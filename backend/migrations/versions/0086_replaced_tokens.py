"""``replaced_tokens``: which session took the place of a token replaced a short time ago

Revision ID: 0086_replaced_tokens
Revises: 0085_song_timed_event
Create Date: 2026-12-25

ADR 0003 amendment of 2026-12-25 "signing out while a rotation is under way" (#1695). A system table
of ``classbeat.auth`` (no ``owner_id``, no RLS, guard 8), like ``sessions``: it is read by the hash
of a token before any user is known. ``classbeat.auth.replaced_tokens`` holds the same definition;
``tests/test_replaced_tokens_schema.py`` keeps the two in step.

One row per replaced token: its SHA-256 (the key), the session that replaced it (the row goes with
that session) and until when it counts. It only ever ends that session and never signs anyone in.

A new, empty table: no existing row is read or locked. The web process of the version before neither
writes nor reads it, so either order of deploying is safe. No grant: the default privileges of
``classbeat_owner`` give ``classbeat_app`` DML on a new table (``docker/postgres/init/10-roles.sql``),
and ``classbeat_maint`` reads none of it. The downgrade drops the table; no session is touched.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0086_replaced_tokens"
down_revision: str | Sequence[str] | None = "0085_song_timed_event"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "CREATE TABLE public.replaced_tokens ("
        "token_hash bytea PRIMARY KEY, "
        "session_id uuid NOT NULL REFERENCES public.sessions (id) ON DELETE CASCADE, "
        "expires_at timestamptz NOT NULL, "
        "CONSTRAINT replaced_tokens_hash_length CHECK (octet_length(token_hash) = 32))"
    )
    op.execute(
        "CREATE INDEX replaced_tokens_session_id_idx ON public.replaced_tokens (session_id)"
    )
    op.execute(
        "CREATE INDEX replaced_tokens_expires_at_idx ON public.replaced_tokens (expires_at)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE public.replaced_tokens")
