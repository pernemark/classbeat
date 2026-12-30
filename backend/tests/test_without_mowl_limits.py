"""Every limit of today for a user with no MOWL connection (ADR 0043 section 6, #1664): each one is
run twice, with and without the connection, and must refuse at the same count with the same words.
Nobody gets more free model calls by not connecting."""

from collections.abc import Awaitable, Callable
from typing import Any

import pytest

from classbeat.design import limits as design_limits
from classbeat.jobs.credits import QuotaRefused
from interprettools import interpreter
from withoutmowltools import AloneEnv, detail

pytestmark = [
    pytest.mark.usefixtures("jenv", "frozen_rate_windows"),
    pytest.mark.parametrize("connected", [True, False]),
]


async def _given(alone: AloneEnv, connected: bool) -> dict[str, Any]:
    """What a start names: the user's connection, or nothing."""
    if not connected:
        return {}
    alone.renv.browser.connection_id = await alone.connect()
    return {"mowl_connection_id": str(alone.renv.browser.connection_id)}


def _base(alone: AloneEnv, connected: bool) -> dict[str, Any]:
    return {} if connected else {"mowl_connection_id": None}


async def test_jobs_at_once(alone: AloneEnv, connected: bool) -> None:
    given = await _given(alone, connected)
    answers = [(await alone.start(**given)).status_code for _ in range(4)]
    assert answers == [201, 201, 429, 429]  # ``pro``'s jobs at once (``plantools``)


async def _capped(*_: Any, **__: Any) -> None:
    raise QuotaRefused("cost", limit=1, used=1, plan="pro")


async def test_the_months_model_cost(
    alone: AloneEnv, connected: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    given = await _given(alone, connected)
    class_id, reading = await alone.read(**given)
    sketched = await alone.skenv.designed((await alone.read(**given))[0])
    target = alone.sql(
        "SELECT id FROM classes WHERE current_revision_id = :r", r=sketched
    ).scalar_one()
    monkeypatch.setattr("classbeat.quota.check_cost", _capped)
    before = alone.ienv.counts()
    again = {"interpret_job_id": str(reading), "answers": [], "note": "Three climbs"}
    calls: list[Callable[[], Awaitable[Any]]] = [
        lambda: alone.start(**given),
        lambda: alone.renv.browser.post(f"/api/classes/{class_id}/reread", again),
        lambda: alone.renv.ask(target, sketched, "Shorter", **_base(alone, connected)),
        lambda: alone.say(target, "Shorter"),
    ]
    for call in calls:
        assert detail(await call()) == (409, "quota")
    assert alone.ienv.counts() == before


async def test_the_months_classes(alone: AloneEnv, connected: bool) -> None:
    """The sketch takes the class's credit; with none left there is no job and no model call."""
    given = await _given(alone, connected)
    class_id, _ = await alone.read(**given)
    alone.sql("UPDATE plans SET classes_per_month = 0 WHERE id = 'pro'")
    try:
        before = alone.ienv.counts()
        assert detail(await alone.ienv.handoff(class_id)) == (409, "quota")
        assert alone.ienv.counts() == before
    finally:
        alone.sql("UPDATE plans SET classes_per_month = 100 WHERE id = 'pro'")


async def test_changes_of_a_class(alone: AloneEnv, connected: bool) -> None:
    given = await _given(alone, connected)
    settings = alone.renv.denv.app.settings
    design_limits.configure(settings.model_copy(update={"revisions_per_class": 1}))
    try:
        class_id, _ = await alone.read(**given)
        sketch = await alone.skenv.designed(class_id)
        alone.renv.use("soundless_revise_good")
        first = await alone.renv.ask(class_id, sketch, "Easier", **_base(alone, connected))
        assert first.status_code == 201, first.text
        await alone.renv.run("revise_draft")
        current = alone.renv.current(class_id)
        assert current is not None
        second = await alone.renv.ask(class_id, current, "Shorter", **_base(alone, connected))
        assert detail(second) == (409, "revision_limit")
        assert detail(await alone.say(class_id, "Shorter")) == (409, "revision_limit")
    finally:
        design_limits.configure(settings)


async def test_requests_in_a_chat(alone: AloneEnv, connected: bool) -> None:
    given = await _given(alone, connected)
    settings = alone.renv.denv.app.settings
    class_id, reading = await alone.read(**given)
    sketched, _ = await alone.read(**given)
    sketch = await alone.skenv.designed(sketched)
    design_limits.configure(settings.model_copy(update={"chat_max_requests": 1}))
    try:
        again = {"interpret_job_id": str(reading), "answers": [], "note": "Three climbs"}
        path = f"/api/classes/{class_id}/reread"
        assert detail(await alone.renv.browser.post(path, again)) == (409, "chat_full")
        asked = await alone.renv.ask(sketched, sketch, "Shorter", **_base(alone, connected))
        assert detail(asked) == (409, "chat_full")
    finally:
        design_limits.configure(settings)


async def test_the_plans_gates_reach_the_sketch(alone: AloneEnv, connected: bool) -> None:
    given = await _given(alone, connected)
    alone.sql("UPDATE plans SET max_class_minutes = 20, games_allowed = false WHERE id = 'pro'")
    try:
        class_id, reading = await alone.read(**given)
        read = alone.ienv.stored_input(reading)["plan_gates"]
        assert (read["max_class_minutes"], read["games"]) == (20, False)
        length = alone.ienv.interpretation(class_id)["brief"]["length_min"]
        assert length <= 20
    finally:
        alone.sql("UPDATE plans SET max_class_minutes = 90, games_allowed = true WHERE id = 'pro'")


async def test_one_model_run_is_recorded_for_each_job(alone: AloneEnv, connected: bool) -> None:
    """Its cost counts toward the month's cap, whoever asked."""
    given = await _given(alone, connected)
    alone.ienv.models(interpreter())
    _, reading = await alone.read(**given)
    runs = alone.sql("SELECT owner_id FROM agent_runs WHERE job_id = :j", j=reading).all()
    assert [r.owner_id for r in runs] == [alone.renv.owner]
