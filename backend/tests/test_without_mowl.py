"""A class before MOWL is connected (ADR 0043 section 6, #1664), against Postgres as
``classbeat_app`` with the fakes: the whole way to a changed sketch with no call to MOWL, the
refusals of every other path, the connection made halfway, and another user's connection."""

import json
from typing import Any
from uuid import UUID

import pytest

from classbeat.design import composer, without_mowl
from classbeat.design.without_mowl import WithoutMowlGate
from designtools import PLAYLIST, FakeMowlMusic
from interprettools import REQUEST, interpreter, refusing
from jobapi import new_key
from sketchtools import NO_MUSIC, composer_on
from withoutmowltools import AloneEnv, detail

pytestmark = pytest.mark.usefixtures("jenv")


async def test_write_confirm_sketch_and_change_with_no_call_to_mowl(
    alone: AloneEnv, fake_mowl: FakeMowlMusic
) -> None:
    calls = len(fake_mowl.requests)
    class_id, reading = await alone.read()
    assert alone.ienv.stored_input(reading)["mowl_connection_id"] is None
    assert alone.ienv.credits() == 0
    sketch = await alone.skenv.designed(class_id)
    assert alone.ienv.credits() == 1  # the class's one credit, as with a connection
    said = await alone.say(class_id, "Easier start")
    assert said.status_code == 201, said.text
    alone.renv.use("soundless_revise_good")
    await alone.renv.run("revise_draft")
    new = alone.renv.current(class_id)
    assert new is not None
    assert new != sketch
    assert alone.skenv.revision(new).provenance["origin"] == "sketch"
    assert alone.ienv.credits() == 1
    assert len(fake_mowl.requests) == calls
    page = (await alone.renv.browser.get(f"/api/classes/{class_id}")).json()
    assert page["begun_without_mowl"] is True


async def test_the_worker_never_looks_for_a_connection_made_after_admission(
    alone: AloneEnv, fake_mowl: FakeMowlMusic
) -> None:
    fake = interpreter()
    alone.ienv.models(fake)
    made = await alone.start()
    await alone.connect()  # while the reading waits in the queue
    calls = len(fake_mowl.requests)
    await alone.ienv.run("interpret_request")
    assert alone.job(made.json()["id"]).state == "completed"
    assert len(fake_mowl.requests) == calls
    assert "Invented Tuesday Mix" not in "".join(str(s) for s in fake.sent)


@pytest.mark.parametrize(
    ("gate", "stored", "expected"),
    [
        (WithoutMowlGate("invite_only", "invite"), None, 201),
        (WithoutMowlGate("invite_only", "open"), None, 409),
        (WithoutMowlGate("invite_only", "open"), "invite", 201),  # tightened in the admin
        (WithoutMowlGate("invite_only", "closed"), None, 201),
        (WithoutMowlGate("always", "open"), None, 201),
        (WithoutMowlGate("never", "invite"), None, 409),
        (None, None, 409),
    ],
)
async def test_the_setting_decides_at_admission_and_on_the_start_page(
    alone: AloneEnv, gate: WithoutMowlGate | None, stored: str | None, expected: int
) -> None:
    without_mowl.configure(gate)
    if stored is not None:
        alone.sql(
            "INSERT INTO app_settings (key, value) VALUES ('signup_mode', CAST(:v AS jsonb))",
            v=json.dumps(stored),
        )
    before = alone.ienv.counts()
    told = (await alone.renv.browser.get("/api/connections")).json()["sketch_without_mowl"]
    made = await alone.start()
    assert made.status_code == expected, made.text
    assert told is (expected == 201)
    if expected == 409:
        assert detail(made) == (409, "not_connected")
        assert alone.ienv.counts() == before  # no class, no job, no credit


async def test_without_the_composer_mowl_comes_first_as_before(alone: AloneEnv) -> None:
    composer_on(alone.renv, False)
    assert detail(await alone.start()) == (409, "not_connected")
    told = (await alone.renv.browser.get("/api/connections")).json()
    assert told["sketch_without_mowl"] is False
    composer.configure(None)


async def test_a_sketch_and_its_change_are_refused_once_the_setting_closes(alone: AloneEnv) -> None:
    class_id, sketch = await alone.sketched()
    other, _ = await alone.read()
    without_mowl.configure(WithoutMowlGate("never", "invite"))
    before = alone.ienv.counts()
    assert detail(await alone.ienv.handoff(other)) == (409, "needs_mowl")
    asked = await alone.renv.ask(class_id, sketch, "Shorter", mowl_connection_id=None)
    assert detail(asked) == (409, "not_connected")
    said = await alone.say(class_id, "Shorter")
    assert detail(said) == (409, "not_connected")
    assert alone.ienv.counts() == before
    await alone.connect()  # and the class goes on
    assert (await alone.ienv.handoff(other)).status_code == 201


# --- everything else keeps the connection --------------------------------------------------------


async def test_a_mix_and_an_unknown_connection_are_refused(alone: AloneEnv) -> None:
    mix = await alone.start(music_override={"source": "mowl_swedebeat_mix", "mix_id": "a" * 8})
    assert mix.status_code in (409, 422)
    stale = await alone.start(mowl_connection_id=str(alone.renv.browser.connection_id))
    assert detail(stale) == (409, "not_connected")  # one that is named is checked as ever


@pytest.mark.parametrize("music", [NO_MUSIC, {"source": "mowl_spotify_playlist"}])
async def test_the_jobs_api_designs_nothing_without_a_connection(
    alone: AloneEnv, music: dict[str, str]
) -> None:
    playlist = {} if music == NO_MUSIC else {"spotify_playlist_id": PLAYLIST}
    given = {"title": "T", "brief": {"text": "x", "length_min": 30}, "music": music | playlist}
    for extra in ({}, {"mowl_connection_id": None}, {"mode": "sketch"}):
        body = {"kind": "design_draft", "input": given | extra}
        made = await alone.renv.browser.post("/api/jobs", body, {"Idempotency-Key": new_key()})
        assert made.status_code == 422, made.text
    assert alone.ienv.counts() == (0, 0, 0)


async def test_a_class_that_is_no_sketch_is_not_changed_without_a_connection(
    alone: AloneEnv,
) -> None:
    await alone.connect()
    made, _ = await alone.read(music_override=NO_MUSIC)
    draft = await alone.skenv.designed(made)
    await alone.disconnect()
    before = alone.ienv.counts()
    asked = await alone.renv.ask(made, draft, "Shorter", mowl_connection_id=None)
    assert detail(asked) == (409, "not_connected")
    assert detail(await alone.say(made, "Shorter")) == (409, "not_connected")
    assert alone.ienv.counts() == before
    assert len(alone.renv.messages(made)) == 1


async def test_a_class_with_no_music_waits_for_mowl_before_its_design(alone: AloneEnv) -> None:
    class_id, _ = await alone.read(music_override=NO_MUSIC)
    before = alone.ienv.counts()
    for _ in range(2):  # nothing is stored: a repeat and a retry say the same
        assert detail(await alone.ienv.handoff(class_id)) == (409, "needs_mowl")
    assert detail(await alone.ienv.handoff(class_id, retry=True)) == (409, "needs_mowl")
    assert alone.ienv.counts() == before
    view = (await alone.renv.browser.get(f"/api/classes/{class_id}/interpretation")).json()
    assert (view["refusal"], view["design_job"]) == (None, None)
    mine = await alone.connect()
    made = await alone.ienv.handoff(class_id)
    assert made.status_code == 201, made.text
    assert alone.ienv.stored_input(UUID(made.json()["job_id"]))["mowl_connection_id"] == str(mine)
    await alone.disconnect()  # a reopened tab afterwards gets the same job, not the question
    again = await alone.ienv.handoff(class_id)
    assert (again.status_code, again.json()["job_id"]) == (200, made.json()["job_id"])


async def test_a_connection_that_must_be_made_again_is_none_for_a_waiting_class(
    alone: AloneEnv,
) -> None:
    """A failed first design would discard the class (ADR 0039), so the class goes on waiting."""
    class_id, _ = await alone.read(music_override=NO_MUSIC)
    await alone.connect()
    alone.sql("UPDATE connections SET status = 'needs_reconnect' WHERE provider = 'mowl'")
    before = alone.ienv.counts()
    assert detail(await alone.ienv.handoff(class_id)) == (409, "needs_mowl")
    assert alone.ienv.counts() == before
    await alone.connect()  # in place: the same connection works again
    assert (await alone.ienv.handoff(class_id)).status_code == 201


async def test_a_running_class_is_read_and_then_waits_for_mowl_and_spotify(
    alone: AloneEnv,
) -> None:
    class_id, _ = await alone.read(
        {"sport": {"value": "running", "origin": "explicit", "quote": "class"}}
        | {"length_min": {"value": 30, "origin": "inferred"}},
        sport_override="running",
        music_override={"source": "mowl_spotify_playlist", "spotify_playlist_id": PLAYLIST},
    )
    assert detail(await alone.ienv.handoff(class_id)) == (409, "needs_mowl")
    await alone.connect()
    assert detail(await alone.ienv.handoff(class_id)) == (409, "needs_spotify")
    view = (await alone.renv.browser.get(f"/api/classes/{class_id}/interpretation")).json()
    assert view["refusal"] is None  # the class waits for this one too
    page = (await alone.renv.browser.get(f"/api/classes/{class_id}")).json()
    assert (page["composer"], page["begun_without_mowl"]) == (True, True)


async def test_a_reading_that_named_a_connection_keeps_todays_behaviour(alone: AloneEnv) -> None:
    alone.renv.browser.connection_id = await alone.connect()
    class_id = await alone.skenv.interpreted()
    await alone.disconnect()
    await alone.connect()  # replaced: another id
    assert detail(await alone.ienv.handoff(class_id)) == (409, "not_connected")


async def test_a_sketch_begun_without_mowl_takes_the_current_connection(alone: AloneEnv) -> None:
    class_id, _ = await alone.read()
    mine = await alone.connect()
    made = await alone.ienv.handoff(class_id)
    assert made.status_code == 201, made.text
    assert alone.ienv.stored_input(UUID(made.json()["job_id"]))["mowl_connection_id"] == str(mine)


# --- the reading again ----------------------------------------------------------------------------


async def test_a_reread_needs_no_connection_only_when_the_reading_had_none(alone: AloneEnv) -> None:
    class_id, reading = await alone.read()
    path, said = f"/api/classes/{class_id}/reread", {"answers": [], "note": "Three climbs"}
    made = await alone.renv.browser.post(path, {**said, "interpret_job_id": str(reading)})
    assert made.status_code == 201, made.text
    assert alone.ienv.stored_input(UUID(made.json()["job_id"]))["mowl_connection_id"] is None
    alone.ienv.models(interpreter())
    await alone.ienv.run("interpret_request")
    alone.renv.browser.connection_id = await alone.connect()
    other = await alone.skenv.interpreted()
    [job] = alone.sql("SELECT id FROM jobs WHERE class_id = :c", c=other).all()
    await alone.disconnect()
    refused = await alone.renv.browser.post(
        f"/api/classes/{other}/reread", {**said, "interpret_job_id": str(job.id)}
    )
    assert detail(refused) == (409, "not_connected")


async def test_a_reread_takes_an_expired_connection_for_none_as_the_handoff_does(
    alone: AloneEnv,
) -> None:
    class_id, reading = await alone.read()
    await alone.connect()
    alone.sql("UPDATE connections SET status = 'needs_reconnect' WHERE provider = 'mowl'")
    body = {"interpret_job_id": str(reading), "answers": [], "note": "Three climbs"}
    made = await alone.renv.browser.post(f"/api/classes/{class_id}/reread", body)
    assert made.status_code == 201, made.text
    job_id = UUID(made.json()["job_id"])
    assert alone.ienv.stored_input(job_id)["mowl_connection_id"] is None
    alone.ienv.models(interpreter())
    await alone.ienv.run("interpret_request")  # and it does not fail on that connection
    assert alone.job(job_id).state == "completed"


@pytest.mark.parametrize(
    ("words", "expected"),
    [("30 minutes on my playlist Sunday Ride", True), (REQUEST, False)],
)
async def test_the_confirm_screen_is_told_only_when_the_words_name_music(
    alone: AloneEnv, words: str, expected: bool
) -> None:
    class_id, _ = await alone.read(request=words)
    path = f"/api/classes/{class_id}/interpretation"
    assert (await alone.renv.browser.get(path)).json()["playlists_need_mowl"] is expected
    await alone.connect()
    assert (await alone.renv.browser.get(path)).json()["playlists_need_mowl"] is False


# --- another user ---------------------------------------------------------------------------------


async def test_no_other_users_connection_or_class_is_ever_reached(
    alone: AloneEnv, browsers: Any
) -> None:
    other = await browsers()  # a user with a MOWL connection
    assert detail(await alone.start(mowl_connection_id=str(other.connection_id))) == (
        409,
        "not_connected",
    )
    class_id, sketch = await alone.sketched()
    soundless, _ = await alone.read(music_override=NO_MUSIC)
    assert detail(await alone.ienv.handoff(soundless)) == (409, "needs_mowl")  # not theirs
    theirs = await other.post(f"/api/classes/{soundless}/design-from-interpretation", None)
    assert detail(theirs) == (404, "not_found")
    asked = await other.post(
        "/api/jobs",
        {
            "kind": "revise_draft",
            "input": {
                "class_id": str(class_id),
                "base_revision_id": str(sketch),
                "request": "Mine now",
            },
        },
        {"Idempotency-Key": new_key()},
    )
    assert asked.status_code == 404, asked.text
    used = alone.sql(
        "SELECT count(*) FROM jobs WHERE owner_id = :o AND input ->> 'mowl_connection_id' = :c",
        o=alone.renv.owner,
        c=str(other.connection_id),
    ).scalar_one()
    assert used == 0


async def test_a_failed_first_reading_leaves_no_class(alone: AloneEnv) -> None:
    alone.ienv.models(refusing())
    made = await alone.start()
    await alone.ienv.run("interpret_request")
    assert alone.job(made.json()["id"]).state == "failed"
    assert alone.ienv.counts()[0] == 0  # discarded, and the emptied row passes the check
