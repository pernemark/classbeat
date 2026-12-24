"""Migration 0085 (ADR 0043 section 7, #1665): ``job_events`` accepts ``song_timed`` after it and
not before; the old kinds are accepted on both sides, so a worker of the version before runs on;
the downgrade deletes only the ``song_timed`` rows and leaves the table append-only. Never the
network."""

import uuid
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from classbeat.jobs.events import MODELS

BACKEND_DIR = Path(__file__).resolve().parent.parent
BEFORE = "0084_per_write_attach"
NEW = "song_timed"
OLD = sorted(set(MODELS) - {NEW})


def _job(conn: Connection) -> tuple[uuid.UUID, uuid.UUID]:
    owner, class_id, job_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, email_normalized, email_verified_at) "
            "VALUES (:o, :e, :e, now())"
        ),
        {"o": owner, "e": f"m85-{owner.hex[:8]}@example.com"},
    )
    conn.execute(
        text("INSERT INTO classes (id, owner_id, title) VALUES (:c, :o, 'x')"),
        {"c": class_id, "o": owner},
    )
    conn.execute(
        text(
            "INSERT INTO jobs (id, owner_id, kind, state, class_id, input, idempotency_key, "
            "request_hash) VALUES (:j, :o, 'design_draft', 'queued', :c, '{}', :k, :h)"
        ),
        {"j": job_id, "o": owner, "c": class_id, "k": uuid.uuid4().hex, "h": b"\0" * 32},
    )
    return owner, job_id


def _add(conn: Connection, owner: uuid.UUID, job_id: uuid.UUID, kinds: list[str]) -> None:
    for kind in kinds:
        conn.execute(
            text(
                "INSERT INTO job_events (owner_id, job_id, seq, kind, lease_version) SELECT :o, :j,"
                " coalesce(max(seq), 0) + 1, :k, 0 FROM job_events WHERE job_id = :j"
            ),
            {"o": owner, "j": job_id, "k": kind},
        )


def _kinds(conn: Connection, job_id: uuid.UUID) -> list[str]:
    rows = conn.execute(
        text("SELECT kind FROM job_events WHERE job_id = :j ORDER BY seq"), {"j": job_id}
    )
    return [r.kind for r in rows]


def test_0085_adds_the_kind_and_the_downgrade_removes_only_its_rows(
    owner_database_url: str, database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CLASSBEAT_MIGRATIONS_DATABASE_URL", owner_database_url)
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    admin = create_engine(database_url)
    try:
        command.downgrade(config, "base")  # whatever an earlier test left
        command.upgrade(config, BEFORE)
        with admin.begin() as conn:
            owner, job_id = _job(conn)
            _add(conn, owner, job_id, OLD)
            with pytest.raises(IntegrityError, match="job_events_kind"), conn.begin_nested():
                _add(conn, owner, job_id, [NEW])
        command.upgrade(config, "0085_song_timed_event")
        with admin.begin() as conn:
            _add(conn, owner, job_id, [NEW, *OLD])  # an older worker's kinds are still accepted
            with pytest.raises(IntegrityError, match="job_events_kind"), conn.begin_nested():
                _add(conn, owner, job_id, ["song_title"])
            assert _kinds(conn, job_id) == [*OLD, NEW, *OLD]
        command.downgrade(config, BEFORE)
        with admin.connect() as conn:
            assert _kinds(conn, job_id) == [*OLD, *OLD]
            forced = conn.execute(
                text(
                    "SELECT relforcerowsecurity FROM pg_class "
                    "WHERE oid = 'public.job_events'::regclass"
                )
            ).scalar_one()
        assert forced is True
        command.upgrade(config, "head")
    finally:
        with admin.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email LIKE 'm85-%'"))
        admin.dispose()
        command.downgrade(config, "base")
