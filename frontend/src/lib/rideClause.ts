// The doubt gate: one clause, and how far it can be read. It is sound when it has no known sign of
// doubt (`rideDoubt`; a negator is one unless it is a plain refusal directly on a part or on music).
// It is plain when it is sound and every word of it is known. A number tied to its field is strong
// evidence and needs a sound clause; a bare word ("sprints", "hard", "music") is weak and needs a
// plain one. Pure.

import { DOUBT_SIGNS } from './rideDoubt'
import { NEUTRAL } from './rideNeutral'
import { COLON, DOUBT, numberAt } from './rideTokens'
import * as w from './rideWords'

/** Stands for an understood "each harder". */
export const BUILD = '+build'

export type Topic = w.PartKind | 'finish' | 'music'

export const PART_KINDS: readonly w.PartKind[] = ['climbs', 'sprints', 'intervals']

export function kindOf(token: string): w.PartKind | null {
  return (
    PART_KINDS.find((kind) => w.PART_WORDS[kind].has(token) || w.PART_PREFIXES[kind].some((start) => token.startsWith(start))) ?? null
  )
}

export interface Clause {
  words: string[]
  /** No known sign of doubt. */
  sound: boolean
  /** Sound, and every word is known. */
  plain: boolean
  /** Where a part or music word is refused ("no sprints"). */
  refused: Set<number>
  /** Where a part word follows "and" after a refusal: neither refused nor asked for. */
  unsure: Set<number>
}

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

function known(words: string[], i: number): boolean {
  const token = words[i] ?? ''
  if (/^\d/.test(token) || numberAt(words, i) !== null || kindOf(token) !== null) return true
  const only = ONLY_IN.get(token)
  if (only !== undefined) return only(words, i)
  if (/^(halv|tre)\p{L}*(timme|time|timmes|times|kvart|kvarts|kvarter)$/u.test(token)) return true
  return token === 'to' || OTHER.has(token) || KNOWN.some((list) => list.has(token))
}

/** "each one harder than the last", "harder and harder": the understood ways to say it builds. */
function markBuild(words: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < words.length; i += 1) {
    const token = words[i] ?? ''
    if (w.HARDER.has(token) && w.AND.has(words[i + 1] ?? '') && words[i + 2] === token) {
      out.push(BUILD)
      i += 2
      continue
    }
    if (w.EACH.has(token)) {
      const between = words[i + 1] ?? ''
      const gap = kindOf(between) !== null || w.EACH_OF.has(between) ? 1 : 0
      if (w.HARDER.has(words[i + gap + 1] ?? '')) {
        let end = i + gap + 1
        for (const than of w.THAN_BEFORE) {
          const length = than.split(' ').length
          if (words.slice(end + 1, end + 1 + length).join(' ') === than) end = Math.max(end, i + gap + 1 + length)
        }
        if (kindOf(between) !== null) out.push(between)
        out.push(BUILD)
        i = end
        continue
      }
    }
    out.push(token)
  }
  return out
}

/** The refusal that starts at the negator `i`: the places it covers, or null when it is not plain. */
function refusal(words: string[], i: number): { refused: number[]; unsure: number[] } | null {
  const refused: number[] = []
  const unsure: number[] = []
  let at = i + 1
  for (;;) {
    if (w.ANY.has(words[at] ?? '')) at += 1
    const token = words[at] ?? ''
    if (kindOf(token) === null && !w.MUSIC_WORDS.has(token)) return null
    refused.push(at)
    const next = words[at + 1]
    if (next !== undefined && !w.AFTER_REFUSAL.has(next)) return null
    const other = words[at + 2] ?? ''
    if (next !== undefined && w.OR.has(next) && !w.NEGATORS.has(other)) at += 2
    else {
      if (next !== undefined && w.AND.has(next) && kindOf(other) !== null) unsure.push(at + 2)
      return { refused, unsure }
    }
  }
}

const TOO_WHAT = ['many', 'much', 'många', 'mycket', 'mange', 'meget']

/** A known sign of doubt at `i`. */
function doubtful(words: string[], i: number, refused: Set<number>): boolean {
  const token = words[i] ?? ''
  const after = words[i + 1] ?? ''
  // sv "för hårt", da "for mange", "to many": too hard, too many
  const effort = Object.values(w.EFFORT_WORDS).some((list) => list.has(after))
  if ((token === 'för' || token === 'for') && (effort || TOO_WHAT.includes(after))) return true
  if (token === 'to' && TOO_WHAT.includes(after)) return true
  // a noun in one language that is a verb in another: da "hold" is a class, "hold the music" is not
  if ((token === 'hold' || token === 'pass') && ['the', 'that', 'those', 'these', 'on', 'off', 'back'].includes(after)) return true
  // "up to 3 climbs" is a bound, "build up to" is not
  if (['up', 'upp', 'op'].includes(token) && ['to', 'till', 'til'].includes(after) && numberAt(words, i + 2) !== null) return true
  // "starts in 45 minutes"
  const unit = words[i + 2] ?? ''
  if (token === 'in' && numberAt(words, i + 1) !== null && (w.MINUTE_UNITS.has(unit) || w.HOUR_UNITS.has(unit))) return true
  // "no climbs or sprints": the "or" of a refusal
  if (w.OR.has(token) && refused.has(i - 1)) return false
  return token === DOUBT || token.endsWith("n't") || DOUBT_SIGNS.has(token)
}

export function judge(clause: string[]): Clause {
  const words = markBuild(clause)
  const out: Clause = { words, sound: true, plain: true, refused: new Set(), unsure: new Set() }
  words.forEach((token, i) => {
    if (w.NEGATORS.has(token)) {
      const found = refusal(words, i)
      if (found === null) out.sound = false
      found?.refused.forEach((n) => out.refused.add(n))
      found?.unsure.forEach((n) => out.unsure.add(n))
      return
    }
    if (doubtful(words, i, out.refused)) out.sound = false
    else if (token !== COLON && !(w.OR.has(token) && out.refused.has(i - 1)) && !known(words, i)) out.plain = false
  })
  out.plain &&= out.sound
  return out
}
