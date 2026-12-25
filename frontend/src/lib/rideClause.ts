// The doubt gate: one clause, and how far it can be read. It is sound when it has no known sign of
// doubt (`rideDoubt`; a negator is one unless it is a plain refusal directly on a part or on music).
// It is plain when it is sound and every word of it is known. A number tied to its field is strong
// evidence and needs a sound clause; a bare word ("sprints", "hard", "music") is weak and needs a
// plain one. Pure.

import { DOUBT_SIGNS } from './rideDoubt'
import { BUILD, kindOf, known } from './rideKnown'
import type { Field } from './rideListed'
import type { Unnamed } from './rideRetract'
import type { Said } from './rideSaid'
import { spanAt } from './rideSpan'
import { COLON, DOUBT, numberAt, type Place } from './rideTokens'
import * as w from './rideWords'

export type Topic = w.PartKind | 'finish' | 'music'

export interface Clause {
  words: string[]
  /** Where each word stands in the instructor's text. */
  at: Place[]
  /** No known sign of doubt. */
  sound: boolean
  /** Sound, and every word is known. */
  plain: boolean
  /** Where a part or music word is refused ("no sprints"). */
  refused: Set<number>
  /** Where a part word follows "and" after a refusal: neither refused nor asked for. */
  unsure: Set<number>
  /** The correction this clause is (`rideSaid`), and where it stands with its full stop. */
  sentence: Sentence | null
  /** The fields it takes back of what stands before it ("skip them", `rideRetract`). */
  voids: ReadonlySet<Field>
  /** Another number with no name: "actually 2" (`rideRetract`). */
  unnamed: Unnamed | null
}

export type Sentence = Said & { at: Place }

/** "each one harder than the last", "harder and harder": the understood ways to say it builds. */
function markBuild(words: string[], places: Place[]): { out: string[]; at: Place[] } {
  const out: string[] = []
  const at: Place[] = []
  /** One word of the result, for the words from `from` to `to`. */
  const put = (token: string, from: number, to = from) => {
    out.push(token)
    at.push([places[from]![0], places[to]![1]])
  }
  for (let i = 0; i < words.length; i += 1) {
    const token = words[i] ?? ''
    if (w.HARDER.has(token) && w.AND.has(words[i + 1] ?? '') && words[i + 2] === token) {
      put(BUILD, i, i + 2)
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
        if (kindOf(between) !== null) put(between, i + 1)
        put(BUILD, i, end)
        i = end
        continue
      }
    }
    put(token, i)
  }
  return { out, at }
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
  // "up to 3 climbs" and "up to an hour" are bounds, "build up to a climb" is not
  const upTo = ['up', 'upp', 'op'].includes(token) && ['to', 'till', 'til'].includes(after)
  if (upTo && (numberAt(words, i + 2) !== null || spanAt(words, i + 2) !== null)) return true
  // "my class is in 45 minutes", "in an hour"; "in 30 seconds" is no time of day
  if (token === 'in' && (spanAt(words, i + 1)?.minutes ?? 0) >= 1) return true
  // "half the 6 sprints", "hälften av de 6 spurterna"; not "half the class easy"
  if (w.SHARES.has(token) && w.SHARE_OF.has(after) && [2, 3, 4].some((n) => numberAt(words, i + n) !== null)) return true
  // "no climbs or sprints": the "or" of a refusal
  if (w.OR.has(token) && refused.has(i - 1)) return false
  return token === DOUBT || token.endsWith("n't") || DOUBT_SIGNS.has(token)
}

export function judge(clause: string[], places: Place[]): Clause {
  const { out: words, at } = markBuild(clause, places)
  const out: Clause = {
    words,
    at,
    sound: true,
    plain: true,
    refused: new Set(),
    unsure: new Set(),
    sentence: null,
    voids: new Set(),
    unnamed: null,
  }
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
