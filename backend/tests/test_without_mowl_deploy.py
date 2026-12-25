"""A deploy, a rollback and the last guards (ADR 0043 section 6, #1664): an older worker that
claims a job with no connection ends it before any model call and its credit comes back; every
create goes through the one check; and the database refuses what the code would let through."""

import asyncio
from types import SimpleNamespace
from typing import Any, ClassVar, cast
from uuid import UUID

import pytest
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError

from classbeat.db import user_session
from classbeat.design import DESIGN_DRAFT, INTERPRET_REQUEST, REVISE_DRAFT, revise, without_mowl
from classbeat.design.interpret_kind import InterpretRequestInput
from classbeat.design.kind import DesignDraftInput
from classbeat.design.revise_input import ReviseDraftInput
from classbeat.design.without_mowl import WithoutMowlGate
from classbeat.jobs import JobFailure, JobKind, JobRun, KindRegistry, queue, settle
from classbeat.jobs import kinds as job_kinds
from classbeat.jobs.bound_admit import bound_admit
from classbeat.jobs.kinds import Admitted, Refused
from classbeat.jobs.runner import Execution, RunConfig, execute
from classbeat.quota.ledger import MeteredLedger
from ctx import make_context
from interprettools import interpreter
from withoutmowltools import AloneEnv

pytestmark = pytest.mark.usefixtures("jenv")


class OldReading(InterpretRequestInput):
    OPTIONAL_CONNECTIONS: ClassVar[frozenset[str]] = frozenset()
    # As every version before this one.
    mowl_connection_id: UUID  # pyright: ignore


class OldDesign(DesignDraftInput):
    OPTIONAL_CONNECTIONS: ClassVar[frozenset[str]] = frozenset()
    mowl_connection_id: UUID  # pyright: ignore


class OldRevise(ReviseDraftInput):
    OPTIONAL_CONNECTIONS: ClassVar[frozenset[str]] = frozenset()
    mowl_connection_id: UUID  # pyright: ignore


async def _old_worker(alone: AloneEnv, new: JobKind, model: type[BaseModel]) -> None:
    ops, registry = alone.renv.denv.ops, KindRegistry()
    registry.register(
        JobKind(
            new.name,
            model,
            new.stages,
            new.run,
            consumes_credit=new.consumes_credit,
            admit=new.admit,
            server_fields=new.server_fields,
        )
    )
    row = await queue.claim(ops.factory, "old", 60, [new.name])
    assert row is not None
    config = RunConfig(lease_seconds=60)
    await execute(Execution(row), ops.factory, registry, config, asyncio.Event())
    await settle(ops.factory, MeteredLedger())


def _ended(alone: AloneEnv, job_id: object) -> tuple[str, str, str]:
    row = alone.job(job_id)
    return row.state, row.error_category, row.credit_state


def _runs(alone: AloneEnv, job_id: object) -> int:
    return alone.sql(
        "SELECT count(*) FROM agent_runs WHERE job_id = :j", j=UUID(str(job_id))
    ).scalar_one()


async def test_an_older_worker_ends_the_reading_and_calls_nothing(alone: AloneEnv) -> None:
    fake = interpreter()
    alone.ienv.models(fake)
    job_id = (await alone.start()).json()["id"]
    await _old_worker(alone, INTERPRET_REQUEST, OldReading)
    assert _ended(alone, job_id) == ("failed", "invalid_input", "none")
    assert (fake.sent, _runs(alone, job_id)) == ([], 0)


async def test_an_older_worker_ends_the_sketch_and_the_credit_comes_back(alone: AloneEnv) -> None:
    class_id, _ = await alone.read()
    made = await alone.ienv.handoff(class_id)
    job_id = made.json()["job_id"]
    assert alone.job(job_id).credit_state == "reserved"
    alone.renv.use("soundless_first_draft")
    await _old_worker(alone, DESIGN_DRAFT, OldDesign)
    assert _ended(alone, job_id) == ("failed", "invalid_input", "released")
    assert _runs(alone, job_id) == 0
    # As after any failed first design (ADR 0039): the empty class is discarded with it.
    assert alone.ienv.counts() == (0, 1, 1)
    held = alone.sql("SELECT state FROM credit_ledger WHERE owner_id = :o", o=alone.renv.owner)
    assert held.scalar_one() == "released"


async def test_an_older_worker_ends_a_change_and_the_sketch_stays(alone: AloneEnv) -> None:
    class_id, sketch = await alone.sketched()
    job_id = (await alone.renv.ask(class_id, sketch, "Shorter", mowl_connection_id=None)).json()[
        "id"
    ]
    before = _runs(alone, job_id)
    await _old_worker(alone, REVISE_DRAFT, OldRevise)
    assert _ended(alone, job_id) == ("failed", "invalid_input", "none")
    assert _runs(alone, job_id) == before == 0
    assert alone.renv.current(class_id) == sketch


# --- the last guards -----------------------------------------------------------------------------


async def test_the_one_check_of_every_create_stops_an_admit_that_forgets(alone: AloneEnv) -> None:
    """``bound_admit`` runs for ``POST /api/jobs`` and every hand-off, after ``admit``."""

    async def admits_all(*_: Any) -> Admitted:
        return Admitted()

    forgetful = job_kinds.JobKind(
        "revise_draft",
        ReviseDraftInput,
        ("revise",),
        REVISE_DRAFT.run,
        admit=admits_all,
        server_fields=REVISE_DRAFT.server_fields,
    )
    given = {"class_id": str(UUID(int=1)), "base_revision_id": str(UUID(int=2)), "request": "x"}
    ctx = make_context(alone.renv.owner)
    for extra, refused in (({}, True), ({"sketch_base": True}, False)):
        bound = bound_admit(forgetful, ReviseDraftInput.model_validate({**given, **extra}))
        assert bound is not None
        answer = await bound(None, ctx)  # pyright: ignore[reportArgumentType]
        assert isinstance(answer, Refused) is refused
        if isinstance(answer, Refused):
            assert answer.reason == "not_connected"


async def test_the_database_refuses_a_job_that_lost_its_connection(alone: AloneEnv) -> None:
    class_id, _ = await alone.read()
    made = await alone.ienv.handoff(class_id)
    with pytest.raises(IntegrityError, match="jobs_mowl_connection"):
        alone.sql(
            "UPDATE jobs SET input = input - 'mode' WHERE id = :j", j=UUID(made.json()["job_id"])
        )


async def test_the_worker_refuses_a_change_of_no_sketch_without_a_connection(
    alone: AloneEnv,
) -> None:
    """Should such a row exist (a rollback of the check), it ends before anything is read: the run
    has only its input here, so any read would fail otherwise."""
    alone.renv.use("soundless_revise_good")
    given = ReviseDraftInput.model_validate(
        {
            "class_id": str(UUID(int=1)),
            "base_revision_id": str(UUID(int=2)),
            "request": "x",
            "base_revision_hash": "0" * 64,
            "request_message_id": str(UUID(int=3)),
        }
    )
    with pytest.raises(JobFailure) as ended:
        await revise.run(cast(JobRun, SimpleNamespace(input=given, approved=False)))
    assert ended.value.category == "not_connected"


async def test_the_sketchs_own_admission_asks_the_setting_too(alone: AloneEnv) -> None:
    """The hand-off asks first; if the setting closes between the two, ``admit`` still refuses."""
    class_id, _ = await alone.read()
    given = DesignDraftInput.model_validate(
        {
            "class_id": str(class_id),
            "brief": alone.ienv.interpretation(class_id)["brief"],
            "music": {"source": "none"},
            "mode": "sketch",
        }
    )
    ctx, factory = make_context(alone.renv.owner), alone.renv.denv.ops.factory
    assert DESIGN_DRAFT.admit is not None
    for setting, reason in (("invite_only", None), ("never", "not_connected")):
        without_mowl.configure(WithoutMowlGate(cast(Any, setting), "invite"))
        async with user_session(factory, ctx) as db:
            answer = await DESIGN_DRAFT.admit(db, ctx, given)
        assert (answer.reason if isinstance(answer, Refused) else None) == reason
