"""The admission of a job without a MOWL connection against the end of a connection and the class
delete (ADR 0005 section 2, #1718; ADR 0043 section 6, #1664).

The check runs inside ``user.create``: the owner's lock is held and it locks no row itself. Each of
the three jobs is run for real, parked right after that check until Postgres reports the other side
blocked, and the other way round. Both must end, and while the other side waits it holds no
connection row.
"""

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any, cast

import pytest

from classbeat import connections
from classbeat.classes import removal
from classbeat.connections import forget
from classbeat.design import without_mowl
from ctx import make_context
from jobcore import JobsEnv
from test_auth_reset_races import parked
from test_class_delete_lock_order import (  # pyright: ignore[reportPrivateUsage]
    BOUND,
    _race,
    _until_blocked,
)
from test_disconnect_lock_order import _parked_after  # pyright: ignore[reportPrivateUsage]
from withoutmowltools import AloneEnv

pytestmark = pytest.mark.usefixtures("jenv")

Call = Callable[[], Awaitable[Any]]


def _env(alone: AloneEnv) -> JobsEnv:
    """What ``_race`` and ``_until_blocked`` use of it: only ``sql``."""
    return cast(JobsEnv, alone)


async def _admission(alone: AloneEnv, job: str) -> tuple[Call, Any]:
    """The request that admits ``job`` with no connection, and its class (None: a new one)."""
    if job == "reading":
        return alone.start, None
    if job == "sketch":
        class_id, _ = await alone.read()
        return lambda: alone.ienv.handoff(class_id), class_id
    class_id, sketch = await alone.sketched()
    ask = lambda: alone.renv.ask(class_id, sketch, "Shorter", mowl_connection_id=None)  # noqa: E731
    return ask, class_id


def _ending(alone: AloneEnv, provider: str) -> Call:
    ops = alone.renv.denv.ops
    return lambda: connections.disconnect(ops.factory, make_context(alone.renv.owner), provider)


@pytest.mark.parametrize("job", ["reading", "sketch", "change"])
@pytest.mark.parametrize("other", ["disconnect", "connect"])
async def test_an_admission_without_mowl_and_a_change_of_the_connection_both_end(
    alone: AloneEnv, monkeypatch: pytest.MonkeyPatch, job: str, other: str
) -> None:
    admit, _ = await _admission(alone, job)
    if job != "sketch":  # its hand-off would take the connection there is
        await alone.connect()  # made in another tab: the job still names none
    gate = parked(monkeypatch, without_mowl, "refusal")
    change = alone.connect if other == "connect" else _ending(alone, "mowl")

    inside, release = gate
    tasks = [asyncio.ensure_future(admit())]
    try:
        await asyncio.wait_for(inside.wait(), BOUND)
        tasks.append(asyncio.ensure_future(change()))
        await asyncio.wait_for(_until_blocked(_env(alone), tasks[1]), BOUND)
        # It waits for the owner's lock with no connection row locked, and the admission has none.
        mine = "SELECT 1 FROM connections WHERE owner_id = :o FOR UPDATE NOWAIT"
        alone.sql(mine, o=alone.renv.owner)
        release.set()
        made, ended = await asyncio.wait_for(asyncio.gather(*tasks), BOUND)
    finally:
        release.set()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
    assert made.status_code == 201, made.text
    assert ended is not False or job == "sketch"
    stored = alone.ienv.stored_input(made.json()["job_id" if job == "sketch" else "id"])
    assert stored["mowl_connection_id"] is None


@pytest.mark.parametrize("job", ["reading", "sketch", "change"])
async def test_a_disconnect_that_holds_its_rows_lets_the_admission_wait_and_end(
    alone: AloneEnv, monkeypatch: pytest.MonkeyPatch, job: str
) -> None:
    admit, _ = await _admission(alone, job)
    if job != "sketch":
        await alone.connect()
    gate = _parked_after(monkeypatch, forget.FORGET_MOWL[1])
    ended, made = await _race(_env(alone), gate, _ending(alone, "mowl"), admit)
    assert made.status_code == 201, made.text
    assert ended is (job != "sketch")


@pytest.mark.parametrize("job", ["sketch", "change"])
@pytest.mark.parametrize("admission_first", [True, False], ids=["admission-holds", "delete-holds"])
async def test_an_admission_without_mowl_and_a_class_delete_both_end(
    alone: AloneEnv, monkeypatch: pytest.MonkeyPatch, job: str, admission_first: bool
) -> None:
    admit, class_id = await _admission(alone, job)
    factory, ctx = alone.renv.denv.ops.factory, make_context(alone.renv.owner)
    delete = lambda: removal.delete(factory, ctx, class_id, confirm_uncertain=False)  # noqa: E731
    if admission_first:
        gate = parked(monkeypatch, without_mowl, "refusal")
        made, deleted = await _race(_env(alone), gate, admit, delete)
        assert (made.status_code, deleted.reason) == (201, "class_busy")
    else:
        gate = parked(monkeypatch, removal, "on_class_delete")
        deleted, made = await _race(_env(alone), gate, delete, admit)
        assert deleted.reason is None
        assert made.status_code in (404, 409), made.text
