import { describe, expect, it } from 'vitest'
import da from '../../i18n/da'
import { en } from '../../i18n/en'
import sv from '../../i18n/sv'
import type { SongsAvailability } from '../songs/MusicChoice'
import { composerSpotifyGate } from './composerSpotifyGate'
import { connectLater } from './connectLater'
import { NO_TAGS, type MusicTags } from './musicTags'

// What the start page says of the connections, over every class x MOWL x Spotify (#1664): what is said must be
// what the server asks for, and nothing may be said while something stops Start.

const MISSING: SongsAvailability = { kind: 'needs_spotify' }
const THERE: SongsAvailability = { kind: 'ready', spotifyConnectionId: 's1' }
const NO_MUSIC: MusicTags = { kind: 'none' }
const CLASSES = { cycling: { running: false, tags: NO_TAGS }, running: { running: true, tags: NO_TAGS }, 'no music': { running: false, tags: NO_MUSIC } } as const

describe('the start page and the connections', () => {
  // [class, MOWL, Spotify, the line, Start is stopped]
  it.each<[keyof typeof CLASSES, boolean, boolean, ReturnType<typeof connectLater>, boolean]>([
    ['cycling', false, false, 'start.later.songs.both', false],
    ['cycling', false, true, 'start.later.songs.mowl', false],
    ['running', false, false, 'start.later.design.both', false],
    ['running', false, true, 'start.later.design.mowl', false],
    ['no music', false, false, 'start.later.design.mowl', false],
    ['no music', false, true, 'start.later.design.mowl', false],
    ['cycling', true, false, null, false],
    ['cycling', true, true, null, false],
    ['running', true, false, null, true], // as before for a user with MOWL
    ['running', true, true, null, false],
    ['no music', true, false, null, false],
    ['no music', true, true, null, false],
  ])('%s, MOWL %s, Spotify %s: %s', (kind, mowl, spotify, line, stopped) => {
    const { running, tags } = CLASSES[kind]
    const songs = spotify ? THERE : MISSING
    const { gate } = composerSpotifyGate(songs, { kind: 'off' }, tags, running, !mowl)
    expect(gate?.blocking === true).toBe(stopped)
    expect(connectLater({ mowl, songs, running, noMusic: tags.kind === 'none', stopped: gate !== null })).toBe(line)
  })

  it('says nothing while something stops Start, such as song picking that is not available', () => {
    const { gate } = composerSpotifyGate({ kind: 'off' }, { kind: 'off' }, NO_TAGS, false, true)
    expect(gate).toEqual({ need: 'unavailable', blocking: true })
    expect(connectLater({ mowl: false, songs: { kind: 'off' }, running: false, noMusic: false, stopped: gate !== null })).toBeNull()
  })

  it('does not wait for the working-playlist consent either before the reading', () => {
    expect(composerSpotifyGate({ kind: 'needs_consent', spotifyConnectionId: 's1' }, { kind: 'off' }, NO_TAGS, true, true).gate).toBeNull()
  })

  it.each([['en', en], ['sv', sv], ['da', da]] as const)('names Spotify only where it is meant, in %s', (_, words) => {
    for (const when of ['songs', 'design'] as const) {
      expect(words[`start.later.${when}.mowl`]).toContain('MOWL')
      expect(words[`start.later.${when}.mowl`]).not.toContain('Spotify')
      expect(words[`start.later.${when}.both`]).toMatch(/MOWL .*Spotify/)
    }
  })
})
