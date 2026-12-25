"""A user with no MOWL connection who writes, confirms and sketches a class (ADR 0043 section 6,
#1664), on the fakes. Never the network, a real account or a model."""

import uuid
from collections.abc import AsyncIterator
from typing import Any
from uuid import UUID

import httpx
import pytest

from classbeat import connections
from classbeat.design import without_mowl
from classbeat.design.without_mowl import WithoutMowlGate
from ctx import make_context
from interprettools import REQUEST, interpreter
from jobapi import new_key
from optools import TOKEN_A
from sketchtools import SketchEnv

INVITED = WithoutMowlGate("invite_only", "invite")


class AloneEnv:
    """``SketchEnv`` for a user whose MOWL connection is gone (``connect`` makes a new one)."""

    def __init__(self, skenv: SketchEnv) -> None:
        self.skenv = skenv
        self.ienv = skenv.ienv
        self.renv = skenv.renv
        self.sql = skenv.sql

    async def disconnect(self) -> None:
        ops = self.renv.denv.ops
        await connections.disconnect(ops.factory, make_context(self.renv.owner), "mowl")

    async def connect(self) -> UUID:
        ops = self.renv.denv.ops
        secret = {"token": TOKEN_A}
        return await connections.save(
            ops.factory, ops.keyring, make_context(self.renv.owner), "mowl", secret
        )

    async def start(self, request: str = REQUEST, **more: Any) -> httpx.Response:
        """``POST /api/jobs`` as the start page sends it with no connection: the field left out."""
        body = {"kind": "interpret_request", "input": {"request": request, **more}}
        return await self.renv.browser.post("/api/jobs", body, {"Idempotency-Key": new_key()})

    async def read(
        self, reading: dict[str, Any] | None = None, request: str = REQUEST, **more: Any
    ) -> tuple[UUID, UUID]:
        self.ienv.models(interpreter(reading))
        made = await self.start(request, **more)
        assert made.status_code == 201, made.text
        job_id = UUID(made.json()["id"])
        await self.ienv.run("interpret_request")
        row = self.renv.denv.ops.row(job_id)
        assert (row.state, row.error_category) == ("completed", None)
        return UUID(made.json()["class_id"]), job_id

    async def sketched(self) -> tuple[UUID, UUID]:
        class_id, _ = await self.read()
        return class_id, await self.skenv.designed(class_id)

    async def say(self, class_id: UUID, body: str) -> httpx.Response:
        """A chat message, stored and submitted as the page does it."""
        message, path = str(uuid.uuid4()), f"/api/classes/{class_id}/pending-messages"
        sent = await self.renv.browser.post(path, {"message_id": message, "body": body})
        assert sent.status_code == 201, sent.text
        return await self.renv.browser.post(f"{path}/{message}/submit")

    def job(self, job_id: object) -> Any:
        return self.renv.denv.ops.row(UUID(str(job_id)))


def detail(answer: httpx.Response) -> tuple[int, str]:
    return answer.status_code, answer.json()["detail"]["reason"]


@pytest.fixture
async def alone(skenv: SketchEnv) -> AsyncIterator[AloneEnv]:
    env = AloneEnv(skenv)
    await env.disconnect()
    without_mowl.configure(INVITED)
    try:
        yield env
    finally:
        without_mowl.configure(None)
        env.sql("DELETE FROM app_settings WHERE key = 'signup_mode'")
