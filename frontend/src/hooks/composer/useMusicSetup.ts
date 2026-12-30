import { useCallback, useEffect, useRef, useState } from 'react'
import { getConnectionsView, type Connection } from '../../api/connections'
import { getMowlPlaylists } from '../../api/jobs'
import { getSpotifyStatus, type SpotifyStatus } from '../../api/spotify'
import { failureOf, type ReadFailure } from '../../lib/readState'
import { songsAvailability } from '../../components/newclass/source'
import type { PlaylistTag } from '../../components/start/musicTags'
import type { SongsAvailability } from '../../components/songs/MusicChoice'

export interface MusicSetup {
  /** What Spotify allows, or null until it is read. */
  songs: SongsAvailability | null
  /** The Spotify status for the consent switch; read only while the consent is missing. */
  status: SpotifyStatus | null
  mowlConnectionId: string | null
  /** The user's MOWL connection: `missing` (none at all) or `again` (it must be made again); null until that is read. */
  mowl: 'connected' | 'again' | 'missing' | null
  /** That connection itself; null for none, and until it is read. */
  mowlRow: Connection | null
  /** A class may be read with no MOWL connection (ADR 0043 section 6). */
  withoutMowl: boolean
  /** The server offers "Scan with the MOWL app". */
  mowlQr: boolean
  /** The instructor's Spotify playlists the composer's picker offers. */
  offered: readonly PlaylistTag[]
  /** Why Spotify's state, or the playlists on offer, could not be read; null when both were. */
  failure: ReadFailure | null
  reading: boolean
  /** Reads Spotify again (after the consent was given, or after a failed read). */
  refresh: () => void
}

/**
 * What the music question and the consent card need beyond the class (ADR 0038 amendment of 2026-11-24):
 * Spotify's state, the consent status and the playlists on offer ("No music" needs no flag, #1543). It reads
 * only while `needed` (a composer class with a decision whose song search has not started), so every
 * other class makes no extra call. A failed first read leaves `songs` as "unreachable": the search waits.
 * The state is read again when the window gets focus or the tab becomes visible, so a Spotify connection
 * or consent made in another tab shows on coming back; a failed re-read keeps what was shown, unless it
 * found the consent missing and then no status: `failure` says so, for the consent card waits for it.
 */
export function useMusicSetup(needed: boolean): MusicSetup {
  const [setup, setSetup] = useState<Omit<MusicSetup, 'refresh' | 'reading'>>({
    songs: null,
    status: null,
    mowlConnectionId: null,
    mowl: null,
    mowlRow: null,
    withoutMowl: false,
    mowlQr: false,
    offered: [],
    failure: null,
  })
  const [reading, setReading] = useState(false)
  const [version, setVersion] = useState(0)
  const loaded = useRef(false)
  useEffect(() => {
    if (!needed) return
    const again = () => {
      if (document.visibilityState !== 'hidden') setVersion((v) => v + 1)
    }
    window.addEventListener('focus', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.removeEventListener('focus', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [needed])
  useEffect(() => {
    if (!needed) return
    const abort = new AbortController()
    void (async () => {
      try {
        const view = await getConnectionsView()
        const songs = await songsAvailability(view.connections, abort.signal)
        // The consent card's place shows (with `status` still null) while its status is read.
        if (songs.kind === 'needs_consent' && !abort.signal.aborted) setSetup((was) => ({ ...was, songs }))
        const status = songs.kind === 'needs_consent' ? await getSpotifyStatus(abort.signal) : null
        let failure: ReadFailure | null = null
        const row = view.connections.find((c) => c.provider === 'mowl')
        const state = row === undefined ? 'missing' : row.status === 'connected' ? 'connected' : 'again'
        // The playlists are read through MOWL: with no connection there is nothing to read, and nothing failed.
        const offered = state === 'missing'
          ? []
          : await getMowlPlaylists(abort.signal).then(
              (found) => found.map((p) => ({ id: p.spotifyPlaylistId, name: p.name })),
              (error: unknown) => {
                failure = failureOf(error)
                return []
              },
            )
        if (abort.signal.aborted) return
        loaded.current = true
        // `songsAvailability` reports a status it could not read as `unreachable` rather than throwing.
        if (songs.kind === 'off' && songs.unreachable === true) failure ??= 'failed'
        setSetup({ songs, status, mowlConnectionId: state === 'connected' ? (row?.id ?? null) : null, mowl: state, mowlRow: row ?? null, withoutMowl: view.sketchWithoutMowl, mowlQr: view.mowlQrEnabled, offered, failure })
        setReading(false)
      } catch (error) {
        if (abort.signal.aborted) return
        setReading(false)
        const failure = failureOf(error)
        setSetup((was) => {
          if (!loaded.current) return { ...was, songs: { kind: 'off', unreachable: true }, failure }
          return was.songs?.kind === 'needs_consent' && was.status === null ? { ...was, failure } : was
        })
      }
    })()
    return () => {
      abort.abort()
    }
  }, [needed, version])
  const refresh = useCallback(() => {
    setReading(true)
    setVersion((v) => v + 1)
  }, [])
  return { ...setup, reading, refresh }
}
