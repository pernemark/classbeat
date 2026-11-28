"""Step 2 of a song pick (``pick``, ADR 0008 section 2): the pool playlist's write and its MOWL
attach. ``write_pool`` ensures the pool playlist and sets it to exactly the candidates (its owner
and consent checks in its decide step, its key the list's own, ``playlists.pool_keys``); the MOWL
attach follows **every** write (key ``spotify:<pool id>:<w16>`` of the replace's key, MOWL's
wrapper is a snapshot, #1535). A pick's replacement search (``pick_search``) writes the grown pool
the same way."""

from classbeat.connections import OpenConnection
from classbeat.crypto.keks import KeyRing
from classbeat.jobs import JobRun
from classbeat.operations.attach import attach_written_playlist
from classbeat.playlists import write_pool
from classbeat.songs.inputs import SongJob


async def write_pool_playlist(
    run: JobRun,
    keyring: KeyRing,
    spotify: OpenConnection,
    given: SongJob,
    track_ids: tuple[str, ...],
) -> tuple[str, int]:
    """Step 2: the pool playlist's id and the MOWL wrapper of this write."""
    await run.stage("pool_write")
    written = await write_pool(run, keyring, spotify, track_ids)
    await run.checkpoint()
    mowl_id = given.mowl_connection_id
    wrapper = await attach_written_playlist(
        run, keyring, written.playlist_id, written.key, connection_id=mowl_id
    )
    return written.playlist_id, wrapper
