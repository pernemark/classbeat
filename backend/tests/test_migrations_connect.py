"""What the migrations print of a connection or a setting (#1672): fixed words and the setting's
name. The command is the image's; the database's port is closed, so nothing leaves the machine."""

from pathlib import Path
from typing import Any

import psycopg
import pytest
from pydantic import SecretStr
from sqlalchemy.exc import OperationalError

from classbeat.config import Settings
from classbeat.config_database import check_database_url
from classbeat.db.migrations_connect import (
    MISSING,
    NO_ENGINE,
    OTHER_REASON,
    REASONS,
    MigrationsNotConnected,
    connect_as_owner,
    reason_of,
)
from classbeat.operator_words import SettingRefused
from logprocess import started

MARK = "mk5d1c"
SETTING = "CLASSBEAT_MIGRATIONS_DATABASE_URL"
OWNER = "postgresql+psycopg://classbeat_owner"


@pytest.mark.parametrize(
    ("url", "told"),
    [
        # A password written into the URL as it is, with an @ in it.
        (f"{OWNER}:start@{{mark}}@127.0.0.1:1/x", "migrations_database_url has an @"),
        (f"{OWNER}:start@{{mark}}/x@127.0.0.1:1/x", "migrations_database_url has an @"),
        (f"{OWNER}:start@{{mark}}:x@127.0.0.1:1/x", "migrations_database_url is not a valid"),
        (f"{OWNER}:start@127.0.0.1:{{mark}}/x", "migrations_database_url is not a valid"),
        ("{mark}://classbeat_owner@127.0.0.1:1/x", "migrations_database_url must use"),
        (f"{OWNER}@127.0.0.1:1/x?{{mark}}=1", "option the driver does not know"),
        (f"{OWNER}@127.0.0.1:1/x?sslmode={{mark}}", SETTING),
        (f"{OWNER}@127.0.0.1:1/x?connect_timeout={{mark}}", SETTING),
        (f"{OWNER}:{{mark}}@127.0.0.1:1/{{mark}}", "nothing listens at the host and port"),
        (f"{OWNER}@/{{mark}}?host=/{{mark}}", SETTING),
        # What the engine itself refuses, before a connection is tried.
        (f"{OWNER}@127.0.0.1:1/x?plugin={{mark}}", "the URL has a part that is not understood"),
        (f"{OWNER}@/x?host=a:1&host=b:{{mark}}", "the URL has a part that is not understood"),
        (f"{OWNER}@127.0.0.1:1/x?sslrootcert=/{{mark}}&sslmode=verify-ca", SETTING),
    ],
)
def test_the_migrations_print_no_part_of_the_url(tmp_path: Path, url: str, told: str) -> None:
    env: dict[str, Any] = {SETTING: url}
    with started("migrate", tmp_path, **env) as running:
        assert running.ended() != 0
        output = running.output()
        assert running.mark not in output.lower()
        assert told in output


def test_a_setting_of_another_kind_follows_the_same_rule(tmp_path: Path) -> None:
    with started("migrate", tmp_path, CLASSBEAT_JOBS_PER_USER="{mark}") as running:
        assert running.ended() != 0
        assert running.mark not in running.output().lower()
        assert "CLASSBEAT_JOBS_PER_USER" in running.output()


@pytest.mark.parametrize("name", ["host@tail", "ta@il/x"])
def test_an_at_sign_outside_the_password_is_refused(name: str) -> None:
    url = SecretStr(f"postgresql+psycopg://u:start@{name}@db/x".replace("/x@db", "@db"))
    with pytest.raises(SettingRefused) as caught:
        check_database_url(url, "database_url")
    assert "database_url" in str(caught.value)
    assert "tail" not in str(caught.value)


@pytest.mark.parametrize(
    "url", ["u:p%40ss@db/x", "u@realm:p@db:5432/x", "u@/x?host=/run/pg", "u@[::1]/x"]
)
def test_a_url_in_its_right_form_is_taken(url: str) -> None:
    value = SecretStr("postgresql+psycopg://" + url)
    assert check_database_url(value, "database_url") is value


# What libpq, the server and psycopg say, each with a value of the URL in it.
SAID = {
    f"failed to resolve host '{MARK}': [Errno -2] Name or service not known": "is not found",
    "connection timeout expired": "no answer in time",
    f'connection failed: connection to server at "{MARK}", port 1 failed: Connection refused': (
        "nothing listens"
    ),
    f'invalid connection option "{MARK}"': "an option the driver does not know",
    f'FATAL:  password authentication failed for user "{MARK}"': "not accepted",
    "fe_sendauth: no password supplied": "no password was given",
    f'FATAL:  role "{MARK}" is not permitted to log in': "may not log in",
    f'FATAL:  no pg_hba.conf entry for host "{MARK}", user "x", database "y"': "does not take",
    f'FATAL:  role "{MARK}" does not exist': "the role in the URL does not exist",
    f'FATAL:  database "{MARK}" does not exist': "the database in the URL does not exist",
    f'invalid sslmode value: "{MARK}"': "TLS",
    f'root certificate file "/{MARK}" does not exist': "TLS",
    "SSL error: certificate verify failed": "TLS",
    f'server certificate for "{MARK}" does not match host name "x"': "TLS",
    "server does not support SSL, but SSL was required": "TLS",
    f"something else about {MARK}": OTHER_REASON,
}


@pytest.mark.parametrize("said", list(SAID))
def test_the_reason_is_told_in_fixed_words(said: str) -> None:
    driver = psycopg.OperationalError(said)
    for error in (driver, OperationalError("SELECT 1", {}, driver)):
        assert SAID[said] in reason_of(error)
        assert MARK not in reason_of(error)


def test_a_reason_leaves_the_advice_to_the_message() -> None:
    for reason in (OTHER_REASON, NO_ENGINE, *(reason for _, reason in (*REASONS, *MISSING))):
        assert "check" not in reason.lower()


def test_every_known_reason_has_its_example() -> None:
    told = {reason_of(psycopg.OperationalError(said)) for said in SAID}
    assert told == {reason for _, reason in (*REASONS, *MISSING)} | {OTHER_REASON}


async def test_the_refusal_holds_no_other_error() -> None:
    settings = Settings(migrations_database_url=SecretStr(f"{OWNER}:{MARK}@127.0.0.1:1/{MARK}"))
    with pytest.raises(MigrationsNotConnected) as caught:
        await connect_as_owner(settings)
    assert caught.value.__cause__ is None
    assert caught.value.__context__ is None
    assert MARK not in str(caught.value)
    assert SETTING in str(caught.value)
    assert "database_owner_password" in str(caught.value)
