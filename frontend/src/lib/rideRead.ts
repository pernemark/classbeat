// What the instructor's words say about the ride, in en, sv and da (ADR 0043 section 5). Pure: no
// React, storage, catalogue or API. It is not the reading: `interpret_request` decides.
//
// Missing a wish is fine, a wrong reading is not (`rideClause`): a number tied to its field is read
// unless a known sign of doubt stands by it; a bare word only from a clause of known words.
//
// Known limits, accepted:
// - a number after a way of leaving out that `rideDoubt` lacks is read as wanted ("nix the 3 climbs");
// - a habit is read as a wish ("we usually do 8 sprints" reads 8);
// - a refusal of its own takes back what stands before it only with a word that points there ("we'll skip them"):
//   one with a noun the reader does not know and no such word ("no rush at the end") takes nothing back;
// - an effort word about one part, said far from it, can be taken for the class;
// - music is seen by music words and a few genres, never by an artist's name;
// - a bare number ("90") is no length.

import type { Clause } from './rideClause'
import { readLength } from './rideLength'
import type { Field } from './rideListed'
import { inOrder, readers } from './rideOrder'
import { readParts } from './rideParts'
import type { Mentions } from './ridePlaces'
import { denied } from './rideRetract'
import { isBuild, isSteady, readEffort, readMusic, wished } from './rideWishes'
import type { Effort } from './rideWords'
import { namedSport, type Sport } from './sportWords'

/** A number of parts, or "some": named without a number. */
export type Count = number | 'some'

export interface RideReading {
  sport: Sport
  /** Minutes, within the backend's bounds. */
  length?: number
  climbs?: Count
  sprints?: Count
  intervals?: Count
  /** A sprint at the end. */
  finish?: true
  /** Each effort harder than the last. */
  build?: true
  effort?: Effort
  steady?: true
  music?: 'named' | 'none'
}

export interface Read {
  reading: RideReading
  /** Where the numbers that were read stand. */
  mentions: Mentions
  /** The clauses, in the order they are written. */
  clauses: Clause[]
}

/** The sport the words name, but not from words that refuse the run ("not a run"). */
function readSport(all: Clause[]): Sport {
  const refused = all.some(({ words }) => words.some((word, i) => namedSport(word) === 'running' && denied(words, i)))
  return refused ? 'cycling' : namedSport(all.map(({ words }) => words.join(' ')).join(' '))
}

export function readPlaces(text: string): Read {
  const all = inOrder(text)
  const reads = readers(all)
  /** The clauses a field is read from. */
  const of = (field: Field) => all.filter((_, i) => reads(field, i))
  const out: RideReading = { sport: readSport(of('sport')) }
  const length = readLength(of('length'))
  if (length !== null) out.length = length.minutes
  const { parts, mentions } = readParts(all, reads)
  Object.assign(out, parts)
  if (length !== null) mentions.length = length.places
  const effort = readEffort(of('effort'), length?.minutes ?? null)
  if (effort !== null) out.effort = effort
  if (wished(of('steady'), isSteady)) out.steady = true
  if (wished(of('build'), isBuild)) out.build = true
  const music = readMusic(of('music'))
  if (music !== null) out.music = music
  return { reading: out, mentions, clauses: all }
}

export const readRide = (text: string): RideReading => readPlaces(text).reading
