import type { CatalogueKey } from '../../i18n/en'
import type { SongsAvailability } from '../songs/MusicChoice'

/**
 * What the start page says of the connections to a user with no MOWL (ADR 0043 section 6; pure): what is asked
 * for later and when, as the server does it. A cycling class with music gets its sketch first and is asked before
 * the song search. A running class and one with "No music" have no sketch: they are asked once the reading is
 * confirmed, before the design. Spotify is named only when it is missing and the class has songs. Null when
 * there is nothing to say: MOWL is connected, or something stops Start now.
 */
export function connectLater(p: {
  mowl: boolean
  songs: SongsAvailability
  running: boolean
  noMusic: boolean
  /** Start is stopped, or the server has just refused for want of Spotify. */
  stopped: boolean
}): CatalogueKey | null {
  if (p.mowl || p.stopped) return null
  const both = p.songs.kind === 'needs_spotify' && !p.noMusic
  if (p.running || p.noMusic) return both ? 'start.later.design.both' : 'start.later.design.mowl'
  return both ? 'start.later.songs.both' : 'start.later.songs.mowl'
}
