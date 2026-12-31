import type { MusicDecision } from '../../api/composerState'
import type { SongsAvailability } from '../../components/songs/MusicChoice'

// What the song search waits for (ADR 0038 amendment of 2026-11-24, decisions 5 to 8; pure). The server
// refuses `fill-songs` for the same reasons, in this order: `music_undecided`, `not_connected`
// (MOWL or Spotify), `press_needed`, `consent_missing`. The page asks first, so it never starts a call it knows is refused.

export type MusicGate =
  | 'ready'
  | 'undecided'
  /** The song search is made through MOWL, and the user has no connection (or, in a class begun without one, none that works). */
  | 'needs_mowl'
  /** Everything is there, in a class begun without MOWL: only the user's press starts the search. */
  | 'press'
  /** Spotify and the consent are still being read: nothing starts yet. */
  | 'checking'
  /** Song picking is not available, or its status could not be read. */
  | 'unavailable'
  | 'not_connected'
  | 'consent_missing'

/** `songs` is null until Spotify's state is read. */
export function songsGate(songs: SongsAvailability | null): Exclude<MusicGate, 'undecided' | 'needs_mowl' | 'press'> {
  if (songs === null) return 'checking'
  switch (songs.kind) {
    case 'ready':
      return 'ready'
    case 'needs_spotify':
      return 'not_connected'
    case 'needs_consent':
      return 'consent_missing'
    case 'off':
      return 'unavailable'
  }
}

/** What ADR 0043 section 6 adds: MOWL is connected later, and the search then waits for a press. */
export interface MowlLater {
  /** The user's MOWL connection; null until that is read. */
  state: 'connected' | 'again' | 'missing' | null
  /** The class was begun without one. */
  begunWithout: boolean
  /** The user pressed "Find songs" for this sketch. */
  pressed: boolean
}

/** The gates whose way on is the class's next step (`classStep_policy`), not a card in the chat. */
export function askOf(gate: MusicGate): 'mowl' | 'spotify' | 'find' | null {
  if (gate === 'needs_mowl') return 'mowl'
  if (gate === 'press') return 'find'
  return gate === 'not_connected' ? 'spotify' : null
}

/**
 * The gate of a class. A class with no decision (an older class, or none the server asked about) is
 * decided: it behaves as before, and the server still enforces the rest. `watching` is false once the
 * song search started for the sketch (or the sketch is not current): nothing is waited for then.
 */
export function musicGate(decision: MusicDecision | null, songs: SongsAvailability | null, watching: boolean, mowl: MowlLater): MusicGate {
  if (decision === null || !watching) return 'ready'
  if (decision.state === 'undecided') return 'undecided'
  // One that must be made again fails the search; a class begun with MOWL says so afterwards, as before.
  if (mowl.state === 'missing' || (mowl.state === 'again' && mowl.begunWithout)) return 'needs_mowl'
  const gate = songsGate(songs)
  return gate === 'ready' && mowl.begunWithout && !mowl.pressed ? 'press' : gate
}
