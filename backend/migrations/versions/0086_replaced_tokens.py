"""``replaced_tokens``: which session took the place of a token replaced a short time ago

Revision ID: 0086_replaced_tokens
Revises: 0085_song_timed_event
Create Date: 2026-12-25

ADR 0003 amendment of 2026-12-25 "a replaced token still ends its session" (#1695). A system table
of ``classbeat.auth`` (no ``owner_id``, no RLS, guard 8), like ``sessions``: it is read by the hash
of a token before any user is known. ``classbeat.auth.replaced_tokens`` holds the same definition;
``tests/test_replaced_tokens_schema.py`` keeps the two in step.

One row per replaced token and session that took its place: the token's SHA-256, the session (the row
goes with it), what replaced the token (``rotation`` or ``sign_in``) and until when it counts. Two
sign-ins sent with one old cookie give two rows, hence the key. A row only ever ends that session and
never signs anyone in.

**Migrate first, then the web process** (the compose files do: ``web`` waits for ``migrate``). The
version before neither reads nor writes the table, so it runs with it. The new web process without
the table answers 500 to every rotation (re-authentication, MFA, step-up), to a sign-in from a
browser that has a session cookie, to sign-out everywhere (after it has ended the sessions), and to a
sign-out whose cookie names no session. So before a downgrade the web process goes back first.

Locks: the table is new and empty and no row of another table is read, but its foreign key takes
``SHARE ROW EXCLUSIVE`` on ``sessions`` (writes wait, reads go on) and the downgrade takes ``ACCESS
EXCLUSIVE`` (both wait), each until the migration's transaction ends, a moment later.

No grant: the default privileges of ``classbeat_owner`` give ``classbeat_app`` DML on a new table
(``docker/postgres/init/10-roles.sql``), and ``classbeat_maint`` reads none of it. The downgrade drops
the table; no session is touched.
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
        "token_hash bytea NOT NULL, "
        "session_id uuid NOT NULL REFERENCES public.sessions (id) ON DELETE CASCADE, "
        "kind text NOT NULL, "
        "expires_at timestamptz NOT NULL, "
        "PRIMARY KEY (token_hash, session_id), "
        "CONSTRAINT replaced_tokens_hash_length CHECK (octet_length(token_hash) = 32), "
        "CONSTRAINT replaced_tokens_kind_known CHECK (kind IN ('rotation', 'sign_in')))"
    )
    op.execute(
        "CREATE INDEX replaced_tokens_session_id_idx ON public.replaced_tokens (session_id)"
    )
    op.execute(
        "CREATE INDEX replaced_tokens_expires_at_idx ON public.replaced_tokens (expires_at)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE public.replaced_tokens")
