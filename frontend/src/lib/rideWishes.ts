// The wishes that are said by a word and not by a number: the effort, a steady or a building ride, the
// music. Pure.

import type { Clause } from './rideClause'
import { BUILD, kindOf } from './rideKnown'
import { numberAt } from './rideTokens'
import * as w from './rideWords'

const LEVELS = ['easy', 'moderate', 'hard'] as const

/** The effort word at `i`; Danish "let" only where it cannot be the English one. */
function levelAt(list: string[], i: number): w.Effort | undefined {
  const token = list[i] ?? ''
  if (token === 'let' && w.DANISH_EASY_BEFORE.has(list[i + 1] ?? '')) return 'easy'
  return LEVELS.find((effort) => w.EFFORT_WORDS[effort].has(token))
}

/** "a bit harder", "lite lättare": which way, not how hard. */
const wayAt = (token: string): w.Effort | undefined => (w.HARDER.has(token) ? 'hard' : w.SOFTER.has(token) ? 'easy' : undefined)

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
export function readEffort(all: Clause[], length: number | null): w.Effort | null {
  const said = new Set<w.Effort>()
  let found: w.Effort | null = null
  for (const { words, plain } of all) {
    words.forEach((token, i) => {
      const level = levelAt(words, i)
      const way = wayAt(token)
      if (way !== undefined) said.add(way)
      if (level === undefined) return
      said.add(level)
      if (!plain) found = null
      else if (ofTheClass(words, i, length)) found = level
    })
  }
  return said.size === 1 ? found : null
}

export function isSteady(list: string[], i: number): boolean {
  const token = list[i] ?? ''
  const zoneTwo = (token === 'zone' || token === 'zon') && numberAt(list, i + 1) === 2
  const even = ['jämnt', 'jämn', 'jævnt', 'jævn'].includes(token) && ['tempo', 'fart', 'pass', 'pas'].includes(list[i + 1] ?? '')
  return (zoneTwo || even || w.STEADY_WORDS.has(token)) && kindOf(list[i + 1] ?? '') === null
}

export function isBuild(list: string[], i: number): boolean {
  const token = list[i] ?? ''
  return token === BUILD || w.BUILD_WORDS.has(token) || ((token === 'build' || token === 'building') && list[i + 1] === 'up')
}

/** What the last clause that touches a yes-or-no wish says: true only from a plain one. */
export function wished(all: Clause[], at: (words: string[], i: number) => boolean): boolean {
  let found = false
  for (const { words, plain } of all) if (words.some((_, i) => at(words, i))) found = plain
  return found
}

export function readMusic(all: Clause[]): 'named' | 'none' | null {
  let found: 'named' | 'none' | null = null
  const wanted = new Set<string>()
  const refusedWords = new Set<string>()
  for (const { words, plain, refused } of all) {
    words.forEach((token, i) => {
      if (!w.MUSIC_WORDS.has(token)) return
      // a refused genre ("no metal") says neither
      const said = !refused.has(i) ? 'named' : w.MUSIC_ITSELF.has(token) ? 'none' : null
      ;(refused.has(i) ? refusedWords : wanted).add(token.replace(/(?<=.)(musik|music)$/, '')) // "rockmusik" is rock
      if (!plain) found = null
      else if (said === 'none') found = said
      // "no music", and then a genre: which of them is not said
      else if (said !== null) found = found === 'none' ? null : said
    })
  }
  // "rock music, no rock": asked for and refused in one text
  return found === 'named' && [...refusedWords].some((token) => wanted.has(token)) ? null : found
}

/** Whether the clause speaks of the effort at all. */
export const saysEffort = (words: string[]): boolean => words.some((token, i) => levelAt(words, i) !== undefined || wayAt(token) !== undefined)
