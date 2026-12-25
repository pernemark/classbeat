"""Test helper (#1648): web and worker as the image runs them, with their whole output kept.

The commands are the ones of the Dockerfile and ``compose.prod.yaml`` (only the address and port
differ), and the database's port is closed, so nothing leaves the machine. ``FAULTS`` is loaded by
the process itself (as ``sitecustomize``): it makes the code fail with errors, warnings and library
lines that quote a value, in the places such a failure can come from.
"""

import json
import os
import re
import secrets
import signal
import socket
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from authtools import TEST_KEK

ROOT = Path(__file__).resolve().parents[2]
FIXED_WORDS = re.compile(r"log line not written, from [\w./-]+:\d+")

FAULTS = '''
import asyncio, gc, logging, os, threading, warnings

MARK = os.environ["FAULT_MARK"]
FAULT = os.environ.get("FAULT", "")
QUOTE = "postgresql://user:" + MARK + "@db/x"
library = logging.getLogger("somelibrary.client")


def fail(text=QUOTE):
    try:
        raise KeyError(text)
    except KeyError as error:
        raise RuntimeError("again with " + text) from error


def in_a_thread(text):
    thread = threading.Thread(target=fail, args=(text,))
    thread.start()
    thread.join()


class Unclean:
    def __init__(self, text):
        self.text = text

    def __del__(self):
        fail(self.text)


class Unwritable(str):
    def __init__(self, text):
        self.text = text

    def __str__(self):
        fail(self.text)

    __repr__ = __str__


async def report(kind, text):
    """The failures that are not the answer's own."""
    own = logging.getLogger("classbeat.fault")
    if kind == "task":
        asyncio.get_running_loop().create_task(later(text))
        await asyncio.sleep(0.05)
        gc.collect()
    elif kind == "callback":
        asyncio.get_running_loop().call_soon(fail, text)
        await asyncio.sleep(0.05)
    elif kind == "thread":
        await asyncio.to_thread(in_a_thread, text)
    elif kind == "unraisable":
        Unclean(text)
        gc.collect()
    elif kind == "warning":
        warnings.warn("careful with " + text)
    elif kind == "library":
        library.warning("GET %s", text)
        library.error("failed " + text, extra={"url": text})
        try:
            fail(text)
        except RuntimeError as error:
            library.error("failed: %s", error)
    elif kind == "own":
        try:
            fail(text)
        except RuntimeError as error:
            own.warning("own line: %s", error, extra={"cause": error, "raw": text.encode()})
            own.warning("several: %s", [error, {"of": error}], extra={"causes": [error]})
        own.warning("ends: %s", "a".join(chr(c) for c in (10, 11, 12, 13, 28, 133, 8232, 8233)))
    elif kind == "unwritable":
        own.warning("number %d", text)
        own.warning("%s", Unwritable(text))


async def later(text):
    fail(text)


def add_routes(app):
    import httpx
    import psycopg
    from fastapi import BackgroundTasks, Request
    from pydantic import BaseModel

    class Model(BaseModel):
        number: int

    async def raised(kind: str, request: Request, background: BackgroundTasks):
        text = str(request.url)
        if kind == "chain":
            fail(text)
        if kind == "group":
            raise ExceptionGroup("all of " + text, [ValueError(text), OSError(111, text)])
        if kind == "pydantic":
            Model(number=text)
        if kind == "client":
            sent = httpx.Request("GET", "https://upstream.test/?ticket=" + MARK)
            httpx.Response(500, request=sent).raise_for_status()
        if kind == "driver":
            raise psycopg.OperationalError("connection to " + text + " failed")
        if kind == "background":
            background.add_task(fail, text)
        await report(kind, text)
        return {"number": 1}

    async def answer(request: Request):
        return {"number": str(request.url)}

    app.add_api_route("/api/fault/answer", answer, response_model=Model)
    app.add_api_route("/api/fault/{kind}", raised)
    app.router.routes[:0] = [app.router.routes.pop(), app.router.routes.pop()][::-1]


def web():
    import classbeat.web as module

    create = module.create_app

    def create_app(settings=None):
        if FAULT == "make":
            fail()
        app = create(settings)
        add_routes(app)
        return app

    module.create_app = create_app

    async def refused(_engine):  # what the app's own start calls
        fail()

    def not_ended(_app):  # what its own end calls
        fail()

    if FAULT == "start":
        module.verify_database_role = refused
    if FAULT == "end":
        module.auth.detach_state = not_ended


def worker():
    import classbeat.worker.loop as module

    run = module.run_worker

    async def run_worker(settings, stop):
        if FAULT == "run":
            fail()
        for kind in filter(None, FAULT.split(",")):
            await report(kind, QUOTE)
        await run(settings, stop)

    module.run_worker = run_worker


{"web": web, "worker": worker, "migrate": lambda: None}[os.environ["FAULT_IN"]]()
'''


def image_command(process: str) -> list[str]:
    """What the image runs for ``web`` (the Dockerfile's ``CMD``), ``worker`` or ``migrate``
    (compose)."""
    if process == "migrate":
        compose = (ROOT / "compose.prod.yaml").read_text("utf-8")
        assert '    command: ["alembic", "upgrade", "head"]' in compose
        return [sys.executable, "-m", "alembic", "upgrade", "head"]
    if process == "web":
        found = re.search(r"^CMD (\[.*\])$", (ROOT / "Dockerfile").read_text("utf-8"), re.M)
    else:
        compose = (ROOT / "compose.prod.yaml").read_text("utf-8")
        found = re.search(r'^    command: (\[.*"classbeat\.worker"\])$', compose, re.M)
    assert found is not None
    command: list[str] = json.loads(found[1])
    assert command[0] == "python"
    return [sys.executable, *command[1:]]


class Running:
    """A started process. ``mark`` is the value that must be nowhere in ``output()``."""

    def __init__(self, process: "subprocess.Popen[bytes]", output: Path, mark: str) -> None:
        self.process, self._output, self.mark = process, output, mark
        self.port = 0

    def output(self) -> str:
        return self._output.read_bytes().decode("utf-8", "replace")

    def wait_for(self, words: str, seconds: float = 30.0) -> None:
        self.wait_until(lambda: words in self.output(), words, seconds)

    def wait_until(self, check: Callable[[], bool], what: str, seconds: float = 30.0) -> None:
        deadline = time.monotonic() + seconds
        while not check():
            assert time.monotonic() < deadline, f"no {what!r} in: {self.output()[-3000:]}"
            assert self.process.poll() is None or check(), (
                f"ended without {what!r}: {self.output()}"
            )
            time.sleep(0.02)

    def ended(self) -> int:
        return self.process.wait(30)

    def stop(self) -> int:
        """As Docker stops it."""
        self.process.send_signal(signal.SIGTERM)
        return self.process.wait(30)

    def lines(self) -> list[dict[str, Any]]:
        """Every line of the output. ``splitlines`` also ends a line at U+0085, U+2028 and U+2029,
        so a line that is not whole JSON fails here."""
        found: list[dict[str, Any]] = []
        for line in self.output().splitlines():
            if FIXED_WORDS.fullmatch(line):
                found.append({"message": line})
            else:
                assert line.startswith("{"), line
                found.append(json.loads(line))
        return found

    def assert_clean(self) -> None:
        assert self.mark.lower() not in self.output().lower()
        self.lines()

    def send(self, data: str) -> str:
        """The status line of the answer to ``data``, sent as it is ("" for none)."""
        with socket.create_connection(("127.0.0.1", self.port), timeout=10) as conn:
            conn.sendall(data.encode("latin-1"))
            got = b""
            while b"\r\n" not in got and (more := conn.recv(4096)):
                got += more
        return got.split(b"\r\n", 1)[0].decode("latin-1")


@contextmanager
def started(
    process: str, folder: Path, *, port: int = 0, files: dict[str, bytes] | None = None, **env: str
) -> Iterator[Running]:
    """``process`` with its two needed secret files (and ``files``) and ``env``; in ``env``,
    ``{mark}`` stands for the value that must not be written."""
    mark = "mk" + secrets.token_hex(12)
    mounted = folder / "secrets"
    mounted.mkdir()
    for name, value in {
        "connection_kek": TEST_KEK.hex().encode(),
        "app_secret_key": b"k" * 40,
        **(files or {}),
    }.items():
        (mounted / name).write_bytes(value.replace(b"{mark}", mark.encode()))
    faults = folder / "faults"
    faults.mkdir()
    (faults / "sitecustomize.py").write_text(FAULTS, encoding="utf-8")
    with socket.socket() as closed:
        closed.bind(("127.0.0.1", 0))
        database = closed.getsockname()[1]
    command = image_command(process)
    if process == "web":
        command += ["--host", "127.0.0.1", "--port", str(port)]  # the later ones win
    settings = {
        "PATH": os.environ["PATH"],
        "PYTHONPATH": str(faults),
        "PYTHONUNBUFFERED": "1",  # as in the Dockerfile
        "CLASSBEAT_SECRETS_DIR": str(mounted),
        "CLASSBEAT_DATABASE_URL": f"postgresql+psycopg://classbeat_app@127.0.0.1:{database}/x",
        "CLASSBEAT_MODEL_PROVIDER": "fake",
        "FAULT_IN": process,
        "FAULT_MARK": mark,
    }
    settings |= {name: value.replace("{mark}", mark) for name, value in env.items()}
    output = folder / "output"
    with output.open("wb") as sink:
        child = subprocess.Popen(  # noqa: S603 - our own interpreter and module
            command,
            cwd=ROOT / "backend",
            env=settings,
            stdin=subprocess.DEVNULL,
            stdout=sink,
            stderr=subprocess.STDOUT,
        )
    try:
        yield Running(child, output, mark)
    finally:
        child.kill()
        child.wait()


@contextmanager
def web(folder: Path, **env: Any) -> Iterator[Running]:
    """Web, once it takes connections."""
    with started("web", folder, **env) as running:
        running.wait_for("Uvicorn running on")
        found = re.search(r"Uvicorn running on http://127\.0\.0\.1:(\d+)", running.output())
        assert found is not None
        running.port = int(found[1])
        yield running
