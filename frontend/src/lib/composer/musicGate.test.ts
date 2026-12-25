import { describe, expect, it } from 'vitest'
import type { MusicDecision } from '../../api/composerState'
import type { SongsAvailability } from '../../components/songs/MusicChoice'
import { musicGate, type MowlLater } from './musicGate'

const UNDECIDED: MusicDecision = { state: 'undecided', choice: null, playlists: 0 }
const DECIDED: MusicDecision = { state: 'decided', choice: 'pick', playlists: 0 }
const READY: SongsAvailability = { kind: 'ready', spotifyConnectionId: 's1' }

const WITH_MOWL: MowlLater = { state: 'connected', begunWithout: false, pressed: false }

describe('the gate of the song search', () => {
  const rows: [string, MusicDecision | null, SongsAvailability | null, boolean, string][] = [
    ['undecided wins over everything, even a connected Spotify', UNDECIDED, READY, true, 'undecided'],
    ['undecided with no Spotify is still undecided', UNDECIDED, { kind: 'needs_spotify' }, true, 'undecided'],
    ['decided, Spotify not read yet', DECIDED, null, true, 'checking'],
    ['decided, no Spotify', DECIDED, { kind: 'needs_spotify' }, true, 'not_connected'],
    ['decided, connected, no consent', DECIDED, { kind: 'needs_consent', spotifyConnectionId: 's1' }, true, 'consent_missing'],
    ['decided, song picking off', DECIDED, { kind: 'off' }, true, 'unavailable'],
    ['decided, status unreadable', DECIDED, { kind: 'off', unreachable: true }, true, 'unavailable'],
    ['decided, connected, consent given', DECIDED, READY, true, 'ready'],
    ['no decision (an older class) behaves as before', null, { kind: 'needs_spotify' }, true, 'ready'],
    ['the search has started: nothing is waited for', UNDECIDED, null, false, 'ready'],
  ]
  it.each(rows)('%s', (_name, decision, songs, watching, gate) => {
    expect(musicGate(decision, songs, watching, WITH_MOWL)).toBe(gate)
  })

  // ADR 0043 section 6: a class begun before MOWL was connected.
  const later: [string, MusicDecision | null, SongsAvailability | null, boolean, Partial<MowlLater>, string][] = [
    ['the music is asked about first', UNDECIDED, READY, true, { state: 'missing', begunWithout: true }, 'undecided'],
    ['then MOWL, before Spotify', DECIDED, { kind: 'needs_spotify' }, true, { state: 'missing', begunWithout: true }, 'needs_mowl'],
    ['then Spotify', DECIDED, { kind: 'needs_spotify' }, true, { begunWithout: true }, 'not_connected'],
    ['then the consent', DECIDED, { kind: 'needs_consent', spotifyConnectionId: 's1' }, true, { begunWithout: true }, 'consent_missing'],
    ['then a press', DECIDED, READY, true, { begunWithout: true }, 'press'],
    ['and only the press starts it', DECIDED, READY, true, { begunWithout: true, pressed: true }, 'ready'],
    ['a press is no connection', DECIDED, READY, true, { state: 'missing', begunWithout: true, pressed: true }, 'needs_mowl'],
    ['MOWL not read yet is not "missing"', DECIDED, null, true, { state: null, begunWithout: true }, 'checking'],
    ['disconnected later, in any class', DECIDED, READY, true, { state: 'missing' }, 'needs_mowl'],
    ['it must be made again: never "press"', DECIDED, READY, true, { state: 'again', begunWithout: true }, 'needs_mowl'],
    ['it must be made again, in a class begun with MOWL: as before', DECIDED, READY, true, { state: 'again' }, 'ready'],
    ['the search has started', DECIDED, READY, false, { state: 'missing', begunWithout: true }, 'ready'],
  ]
  it.each(later)('%s', (_name, decision, songs, watching, mowl, gate) => {
    expect(musicGate(decision, songs, watching, { ...WITH_MOWL, ...mowl })).toBe(gate)
  })
})
