"""Migration 0086 (#1664): the check on a filled table, both ways, and what it lets through."""

import uuid
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, create_engine, text
from sqlalchemy.exc import IntegrityError

BACKEND_DIR = Path(__file__).resolve().parent.parent

BEFORE = "0085_song_timed_event"
NAME = "jobs_mowl_connection"
ID = '{"mowl_connection_id": "00000000-0000-4000-8000-000000000001"}'
NULL = '{"mowl_connection_id": null}'

ACCEPTED = [
    ("interpret_request", NULL),
    ("interpret_request", ID),
    ("design_draft", ID),
    ("design_draft", '{"mowl_connection_id": null, "mode": "sketch"}'),
    ("revise_draft", '{"mowl_connection_id": null, "sketch_base": true}'),
    ("design_with_songs", ID),
    ("studio_songs", "{}"),  # a kind with no such field
    ("test_kind", "{}"),
]
REFUSED = [
    ("design_draft", NULL),
    ("design_draft", "{}"),
    ("design_draft", '{"mode": null, "mowl_connection_id": null}'),
    ("design_draft", '{"mowl_connection_id": 7}'),
    ("revise_draft", NULL),
    ("revise_draft", '{"sketch_base": null, "mowl_connection_id": null}'),
    ("revise_draft", '{"sketch_base": "true", "mowl_connection_id": null}'),
    ("design_with_songs", '{"mowl_connection_id": null, "mode": "sketch", "sketch_base": true}'),
    ("design_with_songs", "{}"),
    ("revise_songs", NULL),
    ("refit_draft", NULL),
    ("save_workout", NULL),
    ("save_workout", "{}"),
    ("update_workout", NULL),
    ("swedebeat_verify_mix", NULL),
    ("a_new_kind", NULL),  # a new kind that writes the field and no connection
]


def _owner(conn: Connection) -> uuid.UUID:
    owner = uuid.uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, email_normalized, email_verified_at) "
            "VALUES (:o, :e, :e, now())"
        ),
        {"o": owner, "e": f"m86-{owner.hex}@example.com"},
    )
    return owner


def _job(conn: Connection, owner: uuid.UUID, kind: str, given: str, **more: Any) -> uuid.UUID:
    class_id, job_id = uuid.uuid4(), uuid.uuid4()
    conn.execute(
        text("INSERT INTO classes (id, owner_id, title) VALUES (:c, :o, 't')"),
        {"c": class_id, "o": owner},
    )
    conn.execute(
        text(
            "INSERT INTO jobs (id, owner_id, kind, state, class_id, input, idempotency_key, "
            "request_hash) VALUES (:j, :o, :kind, 'queued', :c, CAST(:i AS jsonb), :k, :h)"
        ),
        {
            "j": job_id,
            "o": owner,
            "kind": kind,
            "c": class_id,
            "i": given,
            "k": uuid.uuid4().hex,
            "h": b"\0" * 32,
        },
    )
    return job_id


def _discard(conn: Connection, job_id: uuid.UUID) -> None:
    """As ``jobs.discard`` leaves a failed first creation."""
    conn.execute(
        text(
            "UPDATE jobs SET state = 'failed', error_category = 'internal', finished_at = now(), "
            "discarded_class_id = class_id, class_id = NULL, input = '{}' WHERE id = :j"
        ),
        {"j": job_id},
    )


def _state(conn: Connection) -> list[bool]:
    found = conn.execute(
        text("SELECT convalidated FROM pg_constraint WHERE conname = :n"), {"n": NAME}
    )
    return [r.convalidated for r in found]


@pytest.fixture
def ready(owner_database_url: str, database_url: str, monkeypatch: pytest.MonkeyPatch) -> Any:
    monkeypatch.setenv("CLASSBEAT_MIGRATIONS_DATABASE_URL", owner_database_url)
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    admin = create_engine(database_url)
    command.downgrade(config, "base")  # whatever an earlier test left
    command.upgrade(config, BEFORE)
    try:
        yield config, admin
    finally:
        with admin.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email LIKE 'm86-%'"))
        admin.dispose()
        command.downgrade(config, "base")


def test_a_filled_table_is_validated_and_the_check_holds_both_ways(ready: Any) -> None:
    config, admin = ready
    with admin.begin() as conn:
        owner = _owner(conn)
        for kind in ("interpret_request", "design_draft", "revise_draft", "save_workout"):
            _job(conn, owner, kind, ID)
        for kind in ("interpret_request", "design_draft", "design_with_songs"):
            _discard(conn, _job(conn, owner, kind, ID))  # the old rows with no connection
        rows = conn.execute(text("SELECT count(*) FROM jobs")).scalar_one()
    command.upgrade(config, "0086_jobs_mowl_connection")
    with admin.begin() as conn:
        assert _state(conn) == [True]
        assert conn.execute(text("SELECT count(*) FROM jobs")).scalar_one() == rows
        for kind, given in ACCEPTED:
            _job(conn, owner, kind, given)
        for kind, given in REFUSED:
            with pytest.raises(IntegrityError, match=NAME), conn.begin_nested():
                _job(conn, owner, kind, given)
        _discard(conn, _job(conn, owner, "design_draft", ID))
        job_id = _job(conn, owner, "design_draft", ID)
        with pytest.raises(IntegrityError, match=NAME), conn.begin_nested():
            conn.execute(text("UPDATE jobs SET input = '{}' WHERE id = :j"), {"j": job_id})
    command.downgrade(config, BEFORE)  # a rollback with such rows: nothing is lost
    with admin.begin() as conn:
        assert _state(conn) == []
        _job(conn, owner, "design_draft", NULL)


def test_an_old_row_that_breaks_the_rule_stops_the_upgrade_and_it_can_be_run_again(
    ready: Any,
) -> None:
    config, admin = ready
    with admin.begin() as conn:
        owner = _owner(conn)
        bad = _job(conn, owner, "save_workout", NULL)
    with pytest.raises(IntegrityError, match=NAME):
        command.upgrade(config, "0086_jobs_mowl_connection")
    with admin.begin() as conn:
        assert _state(conn) == [False]  # new rows are checked already
        version = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
        assert version == BEFORE
        conn.execute(text("DELETE FROM jobs WHERE id = :j"), {"j": bad})
    command.upgrade(config, "0086_jobs_mowl_connection")
    with admin.connect() as conn:
        assert _state(conn) == [True]
