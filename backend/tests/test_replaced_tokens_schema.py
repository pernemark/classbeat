"""Migration 0086: ``replaced_tokens`` matches ``classbeat.auth.replaced_tokens`` and goes with its
session (#1695)."""

import hashlib
from collections.abc import Iterator
from typing import Any

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from classbeat.auth.replaced_tokens import replaced_tokens
from classbeat.db import SYSTEM_TABLES

H32 = hashlib.sha256(b"x").digest()


@pytest.fixture
def admin(auth_schema: None, database_url: str) -> Iterator[Connection]:
    engine = create_engine(database_url)
    with engine.connect() as connection:
        connection.execute(text("TRUNCATE users CASCADE"))
        connection.commit()
        yield connection
        connection.rollback()
    engine.dispose()


def a_session(admin: Connection) -> Any:
    return admin.execute(
        text(
            "WITH u AS (INSERT INTO users (email, email_normalized, email_verified_at) "
            "VALUES ('a@x.se', 'a@x.se', now()) RETURNING id) "
            "INSERT INTO sessions (user_id, token_hash, expires_at) "
            "SELECT id, sha256('s'), now() + interval '1 day' FROM u RETURNING id"
        )
    ).scalar_one()


def plant(
    admin: Connection, session_id: Any, token_hash: bytes = H32, kind: str = "rotation"
) -> None:
    admin.execute(
        text("INSERT INTO replaced_tokens VALUES (:h, :s, :k, now() + interval '20 minutes')"),
        {"h": token_hash, "s": session_id, "k": kind},
    )


def test_the_table_holds_a_hash_a_session_a_kind_and_a_time_and_nothing_else(
    admin: Connection,
) -> None:
    live = admin.execute(
        text(
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'replaced_tokens'"
        )
    ).all()
    assert {tuple(row) for row in live} == {
        ("token_hash", "bytea", "NO"),
        ("session_id", "uuid", "NO"),
        ("kind", "text", "NO"),
        ("expires_at", "timestamp with time zone", "NO"),
    }
    assert {column.name for column in replaced_tokens.columns} == {row[0] for row in live}
    indexes = admin.execute(
        text("SELECT indexname FROM pg_indexes WHERE tablename = 'replaced_tokens'")
    ).scalars()
    assert set(indexes) == {
        "replaced_tokens_pkey",
        *(str(index.name) for index in replaced_tokens.indexes),
    }


def test_it_is_a_system_table_only_the_app_role_reads(admin: Connection) -> None:
    assert "replaced_tokens" in SYSTEM_TABLES
    for role, privilege, wanted in (
        ("classbeat_app", "SELECT", True),
        ("classbeat_app", "INSERT", True),
        ("classbeat_app", "DELETE", True),
        ("classbeat_app", "TRUNCATE", False),
        ("classbeat_maint", "SELECT", False),
    ):
        found = admin.execute(
            text("SELECT has_table_privilege(:r, 'public.replaced_tokens', :p)"),
            {"r": role, "p": privilege},
        ).scalar_one()
        assert found is wanted, (role, privilege)


@pytest.mark.parametrize("ended", ["sessions", "users"])
def test_a_row_goes_with_its_session_and_its_account(admin: Connection, ended: str) -> None:
    plant(admin, a_session(admin))
    admin.execute(text(f"DELETE FROM {ended}"))  # noqa: S608 (the two names above)
    assert admin.execute(text("SELECT count(*) FROM replaced_tokens")).scalar_one() == 0


def test_one_token_can_lead_to_two_sessions_but_once_to_each(admin: Connection) -> None:
    first = a_session(admin)
    second = admin.execute(
        text(
            "INSERT INTO sessions (user_id, token_hash, expires_at) "
            "SELECT user_id, sha256('s2'), expires_at FROM sessions RETURNING id"
        )
    ).scalar_one()
    plant(admin, first)
    plant(admin, second, kind="sign_in")
    assert [column.name for column in replaced_tokens.primary_key] == ["token_hash", "session_id"]
    with pytest.raises(IntegrityError, match="replaced_tokens_pkey"):
        plant(admin, first, kind="sign_in")


def test_only_the_two_kinds_are_accepted(admin: Connection) -> None:
    session_id = a_session(admin)
    with pytest.raises(IntegrityError, match="replaced_tokens_kind_known"):
        plant(admin, session_id, kind="reset")


def test_only_a_sha_256_is_accepted(admin: Connection) -> None:
    session_id = a_session(admin)
    with pytest.raises(IntegrityError, match="replaced_tokens_hash_length"):
        plant(admin, session_id, b"a token as it is")
