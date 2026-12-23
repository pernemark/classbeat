"""Migration 0084 (ADR 0006 amendment of 2026-12-22, #1549): ``per_write_attach``
is generated for the rows that were there and for new ones, true only for a MOWL Spotify attach
under a per-write key; nothing can write it; the downgrade drops it and keeps every row. Never the
network."""

import secrets
import uuid
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import DBAPIError

from classbeat.operations.attach import attach_request
from classbeat.operations.kinds import ATTACH_KIND, SPOTIFY_REPLACE_KIND

BACKEND_DIR = Path(__file__).resolve().parent.parent
BEFORE = "0083_song_budget_analysis_start"
ID = "7PlayList" + "a" * 13
PER_WRITE = attach_request(ID, write_key="job:pool:1").idempotency_key
PLAIN = attach_request(ID).idempotency_key
CASES = {  # (kind, key) -> the generated value
    (ATTACH_KIND, PER_WRITE): True,
    (ATTACH_KIND, PLAIN): False,
    (ATTACH_KIND, PER_WRITE + "0"): False,
    (ATTACH_KIND, PER_WRITE[:-1]): False,
    (ATTACH_KIND, PER_WRITE + "\n"): False,
    (ATTACH_KIND, "x" + PER_WRITE): False,
    (ATTACH_KIND, f"{PLAIN}:{'A' * 16}"): False,
    (SPOTIFY_REPLACE_KIND, PER_WRITE): False,  # the form alone is not enough
    (SPOTIFY_REPLACE_KIND, "out:planted"): False,
}


def _insert(conn: Connection, owner: uuid.UUID) -> None:
    for kind, key in CASES:
        conn.execute(
            text(
                "INSERT INTO external_operations (owner_id, kind, idempotency_key, request_hash, "
                "state, lease_version) VALUES (:o, :k, :key, :h, 'uncertain', 1)"
            ),
            {"o": owner, "k": kind, "key": key, "h": secrets.token_bytes(32)},
        )


def _user(conn: Connection) -> uuid.UUID:
    owner = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, email_normalized, email_verified_at) "
            "VALUES (:o, :e, :e, now())"
        ),
        {"o": owner, "e": f"m84-{owner.hex[:8]}@example.com"},
    )
    return owner


def _values(conn: Connection, owner: uuid.UUID) -> dict[tuple[str, str], bool | None]:
    rows = conn.execute(
        text(
            "SELECT kind, idempotency_key, per_write_attach FROM external_operations "
            "WHERE owner_id = :o"
        ),
        {"o": owner},
    )
    return {(r.kind, r.idempotency_key): r.per_write_attach for r in rows}


def test_0084_marks_old_and_new_rows_and_the_downgrade_keeps_them(
    owner_database_url: str, database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CLASSBEAT_MIGRATIONS_DATABASE_URL", owner_database_url)
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    admin = create_engine(database_url)
    try:
        command.downgrade(config, "base")  # whatever an earlier test left
        command.upgrade(config, BEFORE)
        with admin.begin() as conn:
            old = _user(conn)
            _insert(conn, old)
        command.upgrade(config, "head")
        with admin.begin() as conn:
            assert _values(conn, old) == CASES
            new = _user(conn)
            _insert(conn, new)
            assert _values(conn, new) == CASES
            for write in (
                "UPDATE external_operations SET per_write_attach = true",
                "INSERT INTO external_operations (owner_id, kind, idempotency_key, request_hash, "
                "state, lease_version, per_write_attach) SELECT owner_id, kind, 'x', request_hash, "
                "state, lease_version, true FROM external_operations LIMIT 1",
            ):
                with pytest.raises(DBAPIError, match="per_write_attach"), conn.begin_nested():
                    conn.execute(text(write))
        command.downgrade(config, BEFORE)
        with admin.connect() as conn:
            kept = conn.execute(text("SELECT count(*) FROM external_operations")).scalar_one()
            column = conn.execute(
                text(
                    "SELECT count(*) FROM information_schema.columns "
                    "WHERE table_name = 'external_operations' AND column_name = 'per_write_attach'"
                )
            ).scalar_one()
        assert (kept, column) == (2 * len(CASES), 0)
        command.upgrade(config, "head")
        with admin.connect() as conn:
            assert _values(conn, old) == CASES
    finally:
        with admin.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email LIKE 'm84-%'"))
        admin.dispose()
        command.downgrade(config, "base")
