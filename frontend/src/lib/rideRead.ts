// What the instructor's words say about the ride, in en, sv and da (ADR 0043 section 5). Pure: no
// React, storage, catalogue or API. It is not the reading: `interpret_request` decides. When in
// doubt it reads nothing, and the sketch assumes.
//
// Known limits: a denial after its word ("spurter nej") is read as wanted; an effort word about one
// part, said far from it, is taken for the class; music is seen by music words and a few genres,
// never by an artist's name; a bare number ("90") is no length; "rolig" and "låt" are left out, as
// they mean other things across the three languages.

import { readLength } from './rideLength'
import { denied, kindOf, readParts } from './rideParts'
import { BREAK, MAX_CHARS, numberAt, tokens } from './rideTokens'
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

/** The one effort level the words give the class; none, or two that differ, is null. */
function readEffort(list: string[], length: number | null): w.Effort | null {
  const found = new Set<w.Effort>()
  list.forEach((token, i) => {
    const next = list[i + 1] ?? ''
    const level =
      token === 'let' && w.DANISH_EASY_BEFORE.has(next)
        ? 'easy'
        : (['easy', 'moderate', 'hard'] as const).find((effort) => w.EFFORT_WORDS[effort].has(token))
    if (level === undefined || denied(list, i) || ['too', 'för', 'for'].includes(list[i - 1] ?? '')) return
    const beside = [list[i - 1], list[i - 2] === BREAK ? undefined : list[i - 2], next, list[i + 2]]
    if (kindOf(next) !== null || beside.some((other) => other !== undefined && w.NOT_THE_CLASS.has(other))) return
    // "30 seconds hard", or "20 min hard" where 20 is not the class's length: a stretch of it
    const before = list[i - 1] ?? ''
    if (w.SECOND_UNITS.has(before) || (w.MINUTE_UNITS.has(before) && numberAt(list, i - 2) !== length)) return
    found.add(level)
  })
  const [only] = found
  return found.size === 1 && only !== undefined ? only : null
}

function isSteady(list: string[], i: number): boolean {
  const token = list[i] ?? ''
  const zoneTwo = (token === 'zone' || token === 'zon') && numberAt(list, i + 1) === 2
  const even = ['jämnt', 'jämn', 'jævnt', 'jævn'].includes(token) && ['tempo', 'fart', 'pass', 'pas'].includes(list[i + 1] ?? '')
  return (zoneTwo || even || w.STEADY_WORDS.has(token)) && kindOf(list[i + 1] ?? '') === null && !denied(list, i)
}

function isBuild(list: string[], i: number): boolean {
  const token = list[i] ?? ''
  if (denied(list, i)) return false
  if (w.BUILD_WORDS.has(token)) return true
  if ((token === 'build' || token === 'building') && list[i + 1] === 'up') return true
  if (!w.HARDER.has(token)) return false
  const before = list.slice(Math.max(i - 3, 0), i)
  // "harder and harder", "each one harder"
  return (w.AND.has(before.at(-1) ?? '') && before.at(-2) === token) || before.some((word) => w.EACH.has(word))
}

function readMusic(list: string[]): 'named' | 'none' | null {
  let named = false
  for (let i = 0; i < list.length; i += 1) {
    const token = list[i] ?? ''
    if (!w.MUSIC_WORDS.has(token)) continue
    if (!denied(list, i)) named = true
    else if (w.MUSIC_ITSELF.has(token)) return 'none'
  }
  return named ? 'named' : null
}

export function readRide(text: string): RideReading {
  const list = tokens(text)
  const out: RideReading = { sport: sportHint(text.slice(0, MAX_CHARS)) }
  const length = readLength(list)
  if (length !== null) out.length = length
  Object.assign(out, readParts(list))
  const effort = readEffort(list, length)
  if (effort !== null) out.effort = effort
  if (list.some((_, i) => isSteady(list, i))) out.steady = true
  if (list.some((_, i) => isBuild(list, i))) out.build = true
  const music = readMusic(list)
  if (music !== null) out.music = music
  return out
}
