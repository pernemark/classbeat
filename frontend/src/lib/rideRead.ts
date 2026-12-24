// What the instructor's words say about the ride, in en, sv and da (ADR 0043 section 5). Pure: no
// React, storage, catalogue or API. It is not the reading: `interpret_request` decides.
//
// Missing a wish is fine, a wrong reading is not (`rideClause`): a number tied to its field is read
// unless a known sign of doubt stands by it; a bare word only from a clause of known words.
//
// Known limits, accepted:
// - a number after a way of leaving out that `rideDoubt` lacks is read as wanted ("nix the 3 climbs");
// - a habit is read as a wish ("we usually do 8 sprints" reads 8);
// - a doubt said in a clause of its own that names nothing ("sprints, I hate them") is not carried back;
// - an effort word about one part, said far from it, can be taken for the class;
// - music is seen by music words and a few genres, never by an artist's name;
// - a bare number ("90") is no length.

import { readLength } from './rideLength'
import { judge, type Clause } from './rideClause'
import { BUILD, kindOf } from './rideKnown'
import { readParts } from './rideParts'
import { clauses, MAX_CHARS, numberAt, tokens } from './rideTokens'
import * as w from './rideWords'
import { sportHint, type Sport } from './sportHint'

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
  effort?: w.Effort
  steady?: true
  music?: 'named' | 'none'
}

const LEVELS = ['easy', 'moderate', 'hard'] as const

/** The effort word at `i`; Danish "let" only where it cannot be the English one. */
function levelAt(list: string[], i: number): w.Effort | undefined {
  const token = list[i] ?? ''
  if (token === 'let' && w.DANISH_EASY_BEFORE.has(list[i + 1] ?? '')) return 'easy'
  return LEVELS.find((effort) => w.EFFORT_WORDS[effort].has(token))
}

/** Whether the effort word at `i` is said of the class, not of a part or a stretch of it. */
function ofTheClass(list: string[], i: number, length: number | null): boolean {
  const next = list[i + 1] ?? ''
  const before = list[i - 1] ?? ''
  if (kindOf(next) !== null || kindOf(before) !== null) return false
  if ([list[i - 1], list[i - 2], next, list[i + 2]].some((other) => other !== undefined && w.NOT_THE_CLASS.has(other))) return false
  // "30 seconds hard", or "20 min hard" where 20 is not the class's length: a stretch of it
  return !w.SECOND_UNITS.has(before) && !(w.MINUTE_UNITS.has(before) && numberAt(list, i - 2) !== length)
}

/** The one effort the words give the class; two different efforts anywhere in the text is none. */
function readEffort(all: Clause[], length: number | null): w.Effort | null {
  const said = new Set<w.Effort>()
  let found: w.Effort | null = null
  for (const { words, plain } of all) {
    words.forEach((_, i) => {
      const level = levelAt(words, i)
      if (level === undefined) return
      said.add(level)
      if (!plain) found = null
      else if (ofTheClass(words, i, length)) found = level
    })
  }
  return said.size === 1 ? found : null
}

function isSteady(list: string[], i: number): boolean {
  const token = list[i] ?? ''
  const zoneTwo = (token === 'zone' || token === 'zon') && numberAt(list, i + 1) === 2
  const even = ['jämnt', 'jämn', 'jævnt', 'jævn'].includes(token) && ['tempo', 'fart', 'pass', 'pas'].includes(list[i + 1] ?? '')
  return (zoneTwo || even || w.STEADY_WORDS.has(token)) && kindOf(list[i + 1] ?? '') === null
}

function isBuild(list: string[], i: number): boolean {
  const token = list[i] ?? ''
  return token === BUILD || w.BUILD_WORDS.has(token) || ((token === 'build' || token === 'building') && list[i + 1] === 'up')
}

/** What the last clause that touches a yes-or-no wish says: true only from a plain one. */
function wished(all: Clause[], at: (words: string[], i: number) => boolean): boolean {
  let found = false
  for (const { words, plain } of all) if (words.some((_, i) => at(words, i))) found = plain
  return found
}

function readMusic(all: Clause[]): 'named' | 'none' | null {
  let found: 'named' | 'none' | null = null
  for (const { words, plain, refused } of all) {
    words.forEach((token, i) => {
      if (!w.MUSIC_WORDS.has(token)) return
      // a refused genre ("no metal") says neither
      const said = !refused.has(i) ? 'named' : w.MUSIC_ITSELF.has(token) ? 'none' : null
      if (!plain) found = null
      else if (said !== null && found !== 'none') found = said
    })
  }
  return found
}

/** The clauses, judged; a "no thanks" of its own takes back the one before it. */
function judged(text: string): Clause[] {
  const out: Clause[] = []
  for (const words of clauses(tokens(text))) {
    const before = out.at(-1)
    const takesBack = words.every((token) => w.TAKE_BACK.has(token)) && !words.every((token) => ['thanks', 'tack', 'tak'].includes(token))
    if (before && takesBack) before.sound = before.plain = false
    else out.push(judge(words))
  }
  return out
}

export function readRide(text: string): RideReading {
  const all = judged(text)
  const out: RideReading = { sport: sportHint(text.slice(0, MAX_CHARS)) }
  const length = readLength(all)
  if (length !== null) out.length = length
  Object.assign(out, readParts(all))
  const effort = readEffort(all, length)
  if (effort !== null) out.effort = effort
  if (wished(all, isSteady)) out.steady = true
  if (wished(all, isBuild)) out.build = true
  const music = readMusic(all)
  if (music !== null) out.music = music
  return out
}
