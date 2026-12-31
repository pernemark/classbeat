"""The account's row delete against every other transaction of the user (ADR 0005 section 2, #1717).

Both deletes take the user's row ``FOR NO KEY UPDATE``, then exclusively at their ``DELETE``, and
then cascade: the user's own (``erase.delete_row``) and the
operator's (``auth.delete_account``, which may take no advisory lock, guard 11). Whoever locks a
job, a class or another owned row takes the user's row first, so the delete waits for it before the
cascade starts. The first part runs pairs for real, as ``test_class_delete_lock_order.py`` does
(one side parked with its row locked until Postgres reports the other blocked); each deadlocked
before. The second part checks every such path: with the user's row held as the ``DELETE`` holds it,
the path waits with no job, class or connection locked.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text

from classbeat import auth, connections
from classbeat.account import erase
from classbeat.classes import (
    beat_one,
    dismissals,
    handoff,
    music_answer,
    preview_sessions,
    selection,
    spotify_corrections,
    studio_sync,
    user_edit,
)
from classbeat.classes import service as classes
from classbeat.classes.studio_songs import (
    _CancelWaiting,  # pyright: ignore[reportPrivateUsage]
)
from classbeat.connections import forget, player_flows, spotify_flows
from classbeat.connections.spotify_consent_policy import CONSENT_VERSION
from classbeat.context import UserContext
from classbeat.db import system_session
from classbeat.jobs import Lease, credits, fenced_session, service, user
from classbeat.jobs.credits import UnmeteredLedger
from classbeat.jobs.user import NewJob
from classbeat.operations import user as operations
from classbeat.plans import redeem
from classbeat.plans.codes import new_code
from classbeat.preview import render_kind
from cliptools import get_clip, new_session, volume_fixture  # noqa: F401 - a fixture
from ctx import make_context
from fktools import created_last
from jobapi import Browser
from jobcore import JobsEnv
from jobtools import digest, new_class, new_job
from studiooutputs import renders_fixture  # noqa: F401 - a fixture
from studiotools import StudioEnv
from test_auth_reset_races import parked
from test_class_delete_lock_order import (  # pyright: ignore[reportPrivateUsage]
    BOUND,
    _jobs_left,
    _race,
    _render,
    _until_blocked,
)
from test_class_delete_lock_order_rows import _owner  # pyright: ignore[reportPrivateUsage]
from test_disconnect_lock_order import (  # pyright: ignore[reportPrivateUsage]
    _connect,
    _parked_after,
    _rows,
)
from test_jobs_discard import _exists, _revision  # pyright: ignore[reportPrivateUsage]
from test_swedebeat_studio_design import (  # pyright: ignore[reportPrivateUsage]
    analysed,  # noqa: F401 - the autouse stand-in of the sandboxed child
    designed,
    spotdown,  # noqa: F401 - the fake spotdown that stand-in answers from
)

EraseRow = Callable[[JobsEnv, UUID], Callable[[], Awaitable[bool]]]


async def _by_the_user(env: JobsEnv, owner: UUID) -> bool:
    return await erase.delete_row(env.factory, make_context(owner))


async def _by_the_operator(env: JobsEnv, owner: UUID) -> bool:
    async with system_session(env.factory) as db:
        return await auth.delete_account(db, owner)


@pytest.fixture(params=[_by_the_user, _by_the_operator], ids=["own", "operator"])
def erase_row(request: pytest.FixtureRequest) -> EraseRow:
    return lambda env, owner: lambda: request.param(env, owner)


def _gone(env: JobsEnv, owner: UUID) -> bool:
    return env.sql("SELECT count(*) FROM users WHERE id = :o", o=owner).scalar_one() == 0


# --- pairs, run for real -----------------------------------------------------------------------


async def test_a_repeated_cancel_and_an_account_delete_both_end(
    browsers: Any, jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, erase_row: EraseRow
) -> None:
    mine: Browser = await browsers(mowl=False)
    owner = mine.user_id
    class_id = new_class(jenv.admin, owner)
    _revision(jenv, owner, class_id)  # keeps the class at the first cancel
    kind = {"kind": "interpret_request", "credit_state": "none"}
    job_id = new_job(jenv.admin, owner, class_id, **kind)
    assert (await mine.post(f"/api/jobs/{job_id}/cancel")).json()["state"] == "cancelled"

    headers = await mine.headers()
    cancel = lambda: mine.client.post(f"/api/jobs/{job_id}/cancel", headers=headers)  # noqa: E731
    gate = parked(monkeypatch, user, "cancel")  # the job row is locked, the class is not
    cancelled, deleted = await _race(jenv, gate, cancel, erase_row(jenv, owner))
    assert (cancelled.status_code, deleted) == (200, True)
    assert _gone(jenv, owner)
    assert _jobs_left(jenv, owner) == []


async def test_a_clip_render_and_an_account_delete_both_end(
    jenv: JobsEnv, erase_row: EraseRow
) -> None:
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    lease = Lease(_render(jenv, owner, class_id), 1, make_context(owner))
    gate = inside, release = asyncio.Event(), asyncio.Event()

    async def attempt() -> bool:
        async with fenced_session(jenv.factory, lease) as fs:
            inside.set()
            await release.wait()
            ids = {"owner_id": owner, "class_id": class_id}
            seen = await fs.db.execute(render_kind._CLASS, ids)  # pyright: ignore[reportPrivateUsage]
            return seen.first() is not None

    assert await _race(jenv, gate, attempt, erase_row(jenv, owner)) == [True, True]
    assert _gone(jenv, owner)
    assert not _exists(jenv, class_id)


@pytest.mark.usefixtures("spotdown_slot_by_default", "volume", "renders")
async def test_a_clip_request_and_an_account_delete_both_end(
    studio: StudioEnv, jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, erase_row: EraseRow
) -> None:
    rider, class_id, _, _ = await designed(studio)
    session = await new_session(rider, class_id)
    owner = _owner(jenv, class_id)
    gate = parked(monkeypatch, preview_sessions, "locked")
    ask = lambda: get_clip(rider, class_id, session)  # noqa: E731
    asked, deleted = await _race(jenv, gate, ask, erase_row(jenv, owner))
    assert (asked.status_code, deleted) == (202, True), asked.text
    assert _gone(jenv, owner)


async def test_a_studio_action_on_an_ended_list_and_an_account_delete_both_end(
    jenv: JobsEnv, monkeypatch: pytest.MonkeyPatch, erase_row: EraseRow
) -> None:
    owner = jenv.user()
    class_id = new_class(jenv.admin, owner)
    ended = new_job(jenv.admin, owner, class_id, state="cancelled", finished_at="2026-01-01")
    ctx, ledger = make_context(owner), UnmeteredLedger()
    new = NewJob("test_kind", "{}", class_id, None, {}, "k" * 24, digest("next"))
    hold = _CancelWaiting(ctx, ended, ledger)
    gate = parked(monkeypatch, _CancelWaiting, "before")
    act = lambda: service.create_held(jenv.factory, ctx, new, limit=5, ledger=ledger, hold=hold)  # noqa: E731
    made, deleted = await _race(jenv, gate, act, erase_row(jenv, owner))
    assert (made.created, deleted) == (True, True)
    assert _gone(jenv, owner)


@pytest.mark.parametrize(
    ("provider", "statement"),
    [("swedebeat", forget.FORGET_PREVIEW[0]), ("mowl", forget.FORGET_MOWL[1])],
    ids=["swedebeat-previews", "mowl-outputs"],
)
async def test_a_disconnect_and_an_account_delete_both_end(
    jenv: JobsEnv,
    monkeypatch: pytest.MonkeyPatch,
    erase_row: EraseRow,
    provider: str,
    statement: object,
) -> None:
    """In the migrated schema the cascade meets the connection first, which the Disconnect holds
    too; with the foreign keys in another order (a restored dump) the pair deadlocked."""
    created_last(jenv, "connections", "users")
    owner = jenv.user()
    _connect(jenv, owner, provider)
    _rows(jenv, owner, new_class(jenv.admin, owner))
    gate = _parked_after(monkeypatch, statement)
    end = lambda: connections.disconnect(jenv.factory, make_context(owner), provider)  # noqa: E731
    assert await _race(jenv, gate, end, erase_row(jenv, owner)) == [True, True]
    assert _gone(jenv, owner)


# --- every path takes the user's row before any other ------------------------------------------


class Seed:
    """A user with a class, a running job, a Spotify connection and a used player link flow."""

    def __init__(self, env: JobsEnv) -> None:
        self.env, self.owner = env, env.user()
        self.ctx: UserContext = make_context(self.owner)
        self.class_id = new_class(env.admin, self.owner)
        self.job = _render(env, self.owner, self.class_id)
        self.connection = _connect(env, self.owner, "spotify")
        self.flow = env.sql(
            "INSERT INTO player_link_flows (owner_id, state_hash, session_hash, verifier, "
            "redirect_uri, expires_at, used_at) VALUES (:o, :s, :s, :v, :u, "
            "now() + interval '1 minute', now()) RETURNING id",
            o=self.owner, s=digest(str(self.owner)), v="v" * 43, u=FLOW["redirect_uri"],
        ).scalar_one()  # fmt: skip

    @property
    def lease(self) -> Lease:
        return Lease(self.job, 1, self.ctx)


async def _fence(s: Seed, alone: bool = False) -> None:
    async with fenced_session(s.env.factory, s.lease, alone=alone):
        pass


ANY: UUID = uuid.uuid4()
EDIT = user_edit.EditIn.model_construct(base_revision_id=ANY, edit_id=None, edit=None)
LATER = music_answer.MusicAnswer(choice="later")
FLOW: dict[str, Any] = {
    "state_hash": b"s" * 32,
    "session_hash": b"t" * 32,
    "verifier": "v" * 43,
    "redirect_uri": "https://classbeat.test/callback",
}
SPOTIFY_FLOW = {**FLOW, "client_id": "c", "confirm_account_change": False, "ttl_seconds": 60}

PATHS: dict[str, Callable[[Seed], Awaitable[Any]]] = {
    "fence": _fence,
    "fence-alone": lambda s: _fence(s, alone=True),
    "cancel": lambda s: service.cancel(s.env.factory, s.ctx, s.job),
    "settle": lambda s: credits.settle_one(s.env.factory, UnmeteredLedger(), s.owner, s.job),
    "end-jobs": lambda s: erase.end_jobs(s.env.factory, s.ctx, UnmeteredLedger(), wait=0),
    "pick": lambda s: classes.pick(s.env.factory, s.ctx, s.class_id, ANY, b"h"),
    "edit": lambda s: user_edit.edit(s.env.factory, s.ctx, s.class_id, EDIT),
    "music-answer": lambda s: music_answer.answer(s.env.factory, s.ctx, s.class_id, LATER),
    "dismiss": lambda s: dismissals.set_dismissed(
        s.env.factory, s.ctx, s.class_id, "x", dismissed=True
    ),
    "beat-one": lambda s: beat_one.change(s.env.factory, s.ctx, s.class_id, ANY, 1, 1),
    "beat-one-row": lambda s: beat_one.clear_row(s.env.factory, s.ctx, s.class_id, ANY),
    "beat-one-all": lambda s: beat_one.clear_all(s.env.factory, s.ctx, s.class_id),
    "offset": lambda s: spotify_corrections.set_offset(
        s.env.factory, s.ctx, s.class_id, ANY, 1, 100
    ),
    "offset-clear": lambda s: spotify_corrections.clear_offset(
        s.env.factory, s.ctx, s.class_id, ANY, 1
    ),
    "match-choice": lambda s: selection.record(s.env.factory, s.ctx, s.class_id, ANY),
    "handoff": lambda s: handoff.begin(s.env.factory, s.ctx, s.class_id),
    "sync-again": lambda s: studio_sync.sync_again(
        s.env.factory, s.ctx, s.class_id, ANY, "working_copy"
    ),
    "do-it-anyway": lambda s: operations.do_it_anyway(s.env.factory, s.ctx, ANY),
    "pool-consent": lambda s: connections.give_pool_consent(s.env.factory, s.ctx, CONSENT_VERSION),
    "spotify-flow": lambda s: spotify_flows.create_flow(s.env.factory, s.ctx, **SPOTIFY_FLOW),
    "player-flow": lambda s: player_flows.create_link_flow(s.env.factory, s.ctx, **FLOW),
    "redeem": lambda s: redeem.redeem_code(s.env.factory, s.ctx, new_code()[0]),
}


@pytest.mark.parametrize("name", PATHS)
async def test_a_path_waits_for_the_users_row_with_no_other_row_locked(
    jenv: JobsEnv, name: str
) -> None:
    s = Seed(jenv)
    with jenv.admin.engine.connect() as other:
        other.execution_options(isolation_level="READ COMMITTED")  # the admin engine autocommits
        other.execute(text("SELECT 1 FROM users WHERE id = :o FOR UPDATE"), {"o": s.owner})
        task = asyncio.ensure_future(PATHS[name](s))
        try:
            await asyncio.wait_for(_until_blocked(jenv, task), BOUND)
            for table, row in (
                ("jobs", s.job),
                ("classes", s.class_id),
                ("connections", s.connection),
                ("player_link_flows", s.flow),
            ):
                jenv.sql(f"SELECT 1 FROM {table} WHERE id = :id FOR UPDATE NOWAIT", id=row)  # noqa: S608
            other.rollback()
            await asyncio.wait_for(asyncio.gather(task, return_exceptions=True), BOUND)
            assert "deadlock" not in str(task.exception() or "")
        finally:
            other.rollback()
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)


@pytest.mark.parametrize("alone", [False, True])
async def test_only_a_fence_that_is_alone_waits_for_the_owners_lock(
    jenv: JobsEnv, alone: bool
) -> None:
    """A heartbeat goes on while the user's own action holds the owner's lock."""
    s = Seed(jenv)
    with jenv.admin.engine.connect() as other:
        other.execution_options(isolation_level="READ COMMITTED")
        other.execute(text("SELECT 1 FROM users WHERE id = :o FOR NO KEY UPDATE"), {"o": s.owner})
        task = asyncio.ensure_future(_fence(s, alone=alone))
        try:
            if alone:
                await asyncio.wait_for(_until_blocked(jenv, task), BOUND)
                other.rollback()
            await asyncio.wait_for(task, BOUND)
        finally:
            other.rollback()
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
