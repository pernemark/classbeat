// What one word is to the reader: the part it names, whether it names the class, whether it is known.
// Pure.

import { NEUTRAL } from './rideNeutral'
import { numberAt } from './rideTokens'
import * as w from './rideWords'

/** Stands for an understood "each harder". */
export const BUILD = '+build'

export const PART_KINDS: readonly w.PartKind[] = ['climbs', 'sprints', 'intervals']

export function kindOf(token: string): w.PartKind | null {
  return (
    PART_KINDS.find((kind) => w.PART_WORDS[kind].has(token) || w.PART_PREFIXES[kind].some((start) => token.startsWith(start))) ?? null
  )
}

/** A part's name that is a class's: "backpass", "intervalhold". "Hillreps" are parts. */
const CLASS_COMPOUND = /.(pass|pas|träning|træning|hold|klass)(et|en)?$/u

export const isClassCompound = (token: string) => kindOf(token) !== null && CLASS_COMPOUND.test(token)

const KNOWN: readonly ReadonlySet<string>[] = [
  NEUTRAL,
  w.ARTICLES,
  w.CLASS_WORDS,
  w.MAKE,
  w.ADJECTIVES,
  w.BLOCKS,
  w.HOUR_UNITS,
  w.MINUTE_UNITS,
  w.SECOND_UNITS,
  w.HALF,
  w.QUARTER,
  w.PART_OF_CLASS,
  w.REPEATS,
  w.FINISH_WORDS,
  w.END_WORDS,
  w.STEADY_WORDS,
  w.BUILD_WORDS,
  w.HARDER,
  w.MUSIC_WORDS,
  ...Object.values(w.EFFORT_WORDS),
]
const OTHER = new Set(['build', 'building', 'start', 'starts', 'starte', 'börja', 'börjar', 'avsluta', 'halvanden', 'halvannan', 'm', 'h', 'jämnt', 'jämn', 'jævnt', 'jævn', 'tempo', 'fart', BUILD])

/** "half an hour", not "half the sprints". */
const isHalfHour = (words: string[], i: number) =>
  w.HOUR_UNITS.has(words[i + 1] ?? '') ||
  (w.ARTICLES.has(words[i + 1] ?? '') && w.HOUR_UNITS.has(words[i + 2] ?? '')) ||
  (w.ARTICLES.has(words[i - 1] ?? '') && w.AND.has(words[i - 2] ?? ''))

/** Words that are plain only where they stand in one phrase ("all out", not "climbs are out"). */
const ONLY_IN: ReadonlyMap<string, (words: string[], i: number) => boolean> = new Map([
  ['all', (words, i) => words[i + 1] === 'out'],
  ['out', (words, i) => words[i - 1] === 'all'],
  ['up', (words, i) => ['build', 'building', 'builds', 'warm'].includes(words[i - 1] ?? '')],
  ['down', (words, i) => ['cool', 'warm'].includes(words[i - 1] ?? '')],
  ['let', (words, i) => w.DANISH_EASY_BEFORE.has(words[i + 1] ?? '')],
  ['end', (words, i) => ['the', 'til', 'till'].includes(words[i - 1] ?? '')],
  ['slut', (words, i) => ['the', 'til', 'till'].includes(words[i - 1] ?? '')],
  ...['sist', 'sidst'].map((word): [string, (words: string[], i: number) => boolean] => [word, (words, i) => ['til', 'till', 'på'].includes(words[i - 1] ?? '')]),
  ['half', isHalfHour],
  ['halv', isHalfHour],
  ['halvt', isHalfHour],
  // "in the morning", not "starts in 45 minutes"
  ['in', (words, i) => ['my', 'our'].includes(words[i + 1] ?? '') || (words[i + 1] === 'the' && ['morning', 'afternoon', 'evening'].includes(words[i + 2] ?? ''))],
  // "I want" and sv "i kväll", not the preposition in "i backe"
  ['i', (words, i) => ['want', 'need', 'would', 'have', 'like', 'am', 'morgon', 'morgen', 'kväll', 'aften', 'eftermiddag', 'dag', 'lave', 'mitt', 'min', 'mit'].includes(words[i + 1] ?? '')],
  // "give the sprints a rest"
  ...['rest', 'vila', 'pause', 'paus'].map((word): [string, () => boolean] => [word, () => false]),
])

/** Whether the reader knows the word at `i`; one it does not know leaves its clause not plain. */
export function known(words: string[], i: number): boolean {
  const token = words[i] ?? ''
  if (/^\d/.test(token) || numberAt(words, i) !== null || kindOf(token) !== null) return true
  const only = ONLY_IN.get(token)
  if (only !== undefined) return only(words, i)
  if (/^(halv|tre)\p{L}*(timme|time|timmes|times|kvart|kvarts|kvarter)$/u.test(token)) return true
  return token === 'to' || OTHER.has(token) || KNOWN.some((list) => list.has(token))
}
