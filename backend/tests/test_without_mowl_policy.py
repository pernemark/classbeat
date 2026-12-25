"""Who may start without MOWL, and which jobs may lack it (ADR 0043 section 6, #1664): the pure
rules and the guard that keeps the models, the policy and the database's check equal."""

import importlib.util
import re
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

import classbeat.web  # noqa: F401 - registers every kind the web app admits
from classbeat.classes.begun_without_mowl import names_own_music, read_without_mowl
from classbeat.config import Settings
from classbeat.jobs import KINDS
from classbeat.jobs import without_mowl_policy as policy
from classbeat.jobs.inputs import JobInput

MIGRATION = (
    Path(__file__).resolve().parent.parent
    / "migrations"
    / "versions"
    / "0086_jobs_mowl_connection.py"
)


@pytest.mark.parametrize(
    ("setting", "signup", "expected"),
    [
        ("invite_only", "invite", True),
        ("invite_only", "closed", True),
        ("invite_only", "open", False),  # opening sign-up does not open model calls
        ("invite_only", "anything", False),
        ("always", "open", True),
        ("always", "invite", True),
        ("never", "invite", False),
        ("never", "closed", False),
        ("never", "open", False),
    ],
)
def test_the_setting_and_the_effective_sign_up_mode_decide(
    setting: Any, signup: str, expected: bool
) -> None:
    assert policy.allowed(setting, signup) is expected


def test_the_setting_is_invite_only_by_default_and_refuses_anything_else() -> None:
    assert Settings().sketch_without_mowl == "invite_only"
    assert policy.DEFAULT == "invite_only"
    with pytest.raises(ValidationError):
        Settings.model_validate({"sketch_without_mowl": "sometimes"})


@pytest.mark.parametrize(
    ("kind", "stored", "expected"),
    [
        ("interpret_request", {}, True),
        ("design_draft", {"mode": "sketch"}, True),
        ("design_draft", {}, False),
        ("design_draft", {"mode": None}, False),
        ("revise_draft", {"sketch_base": True}, True),
        ("revise_draft", {"sketch_base": "true"}, False),
        ("revise_draft", {"mode": "sketch"}, False),
        ("design_with_songs", {"mode": "sketch", "sketch_base": True}, False),
        ("save_workout", {}, False),
        ("a_new_kind", {}, False),
    ],
)
def test_exactly_three_jobs_may_lack_the_connection(
    kind: str, stored: dict[str, Any], expected: bool
) -> None:
    assert policy.may_lack(kind, stored) is expected


def test_only_the_three_kinds_declare_it_optional() -> None:
    optional = {
        k.name: k.input_model.OPTIONAL_CONNECTIONS
        for k in KINDS
        if issubclass(k.input_model, JobInput) and k.input_model.OPTIONAL_CONNECTIONS
    }
    mowl = frozenset({"mowl"})
    assert optional == {"interpret_request": mowl, "design_draft": mowl, "revise_draft": mowl}


REQUIRED = sorted(
    k.name
    for k in KINDS
    if policy.FIELD in k.input_model.model_fields
    and k.name not in ("interpret_request", "design_draft", "revise_draft")
)


@pytest.mark.parametrize("kind", REQUIRED)
@pytest.mark.parametrize("given", [{}, {"mowl_connection_id": None}])
def test_every_other_kind_refuses_an_input_without_it(kind: str, given: dict[str, Any]) -> None:
    found = KINDS.get(kind)
    assert found is not None
    with pytest.raises(ValidationError) as refused:
        found.parse_input(given)
    assert ("mowl_connection_id",) in [e["loc"] for e in refused.value.errors()]


def test_those_kinds_are_the_six_known_ones() -> None:
    assert REQUIRED == [
        "design_with_songs",
        "refit_draft",
        "revise_songs",
        "save_workout",
        "swedebeat_verify_mix",
        "update_workout",
    ]


def test_the_database_names_every_kind_that_has_the_field() -> None:
    """A new kind with a MOWL connection must be added to the check (a new migration): without it,
    an input that leaves the field out altogether would pass."""
    spec = importlib.util.spec_from_file_location("m0086", MIGRATION)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    named = set(re.findall(r"'([a-z_]+)'", module.NEEDS))
    assert named == {k.name for k in KINDS if policy.FIELD in k.input_model.model_fields}


@pytest.mark.parametrize(
    ("words", "expected"),
    [
        ("45 minutes on my playlist Sunday Ride", True),
        ("Kör min spellista Söndag", True),
        ("Brug min spilleliste fra i går", True),
        ("use my Tuesday mix", True),
        ("min tisdagsmix, 45 minuter", True),
        ('kör mixen "Backe upp"', True),
        ("a mix of climbs and sprints", False),
        ("my class: a mix of climbs", False),
        ("en mix av backar och spurter", False),
        ("80s and 90s, 45 minutes, three hills", False),
        ("", False),
    ],
)
def test_the_words_that_seem_to_name_the_users_own_music(words: str, expected: bool) -> None:
    assert names_own_music(words) is expected


def test_a_reading_without_the_key_is_not_one_made_without_mowl() -> None:
    assert read_without_mowl({"mowl_connection_id": None}) is True
    assert read_without_mowl({"mowl_connection_id": "x"}) is False
    assert read_without_mowl({}) is False  # a discarded job's emptied input
    assert read_without_mowl(None) is False
