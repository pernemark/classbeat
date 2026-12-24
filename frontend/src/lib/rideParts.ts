// The climbs, sprints and intervals the clauses name, and what they refuse. Pure.

import type { Clause, Topic } from './rideClause'
import { isClassCompound, kindOf, PART_KINDS } from './rideKnown'
import { COLON, numberAt, RANGE } from './rideTokens'
import type { Count } from './rideRead'
import * as w from './rideWords'

export const MAX_COUNT: Record<w.PartKind, number> = { climbs: 10, sprints: 20, intervals: 20 }

const isTimes = (token: string | undefined) => token === 'x' || token === '×'
const isUnit = (token: string) => token === 'm' || w.MINUTE_UNITS.has(token) || w.SECOND_UNITS.has(token) || w.HOUR_UNITS.has(token)

/** The count a number at `i` says; a range is its lower end, a zone or "3 x 4" is none. */
function countAt(list: string[], i: number): number | null {
  const number = numberAt(list, i)
  const link = list[i - 1] ?? ''
  if (number === null || isTimes(link) || link === 'zone' || link === 'zon') return null
  const low = link === RANGE || link === 'to' || link === 'till' || link === 'til' ? numberAt(list, i - 2) : null
  return low ?? number
}

/** A count, and whether a number says it ("a climb" is one, but only a word). */
interface Counted {
  n: number
  numbered: boolean
}

const numbered = (n: number | null): Counted | null => (n === null ? null : { n, numbered: true })

/** How far after a part the class it describes may stand: "a hill and sprint repeats session". */
const PHRASE = 4

/** "a hill session", "an interval and sprint class": what stands before the part at `i` is the class's. */
function describesClass(list: string[], i: number): boolean {
  if (isClassCompound(list[i] ?? '')) return true
  for (const token of list.slice(i + 1, i + 1 + PHRASE)) {
    if (w.CLASS_WORDS.has(token) || isClassCompound(token)) return true
    if (w.NEW_PHRASE.has(token) || numberAt([token], 0) !== null) return false
  }
  return false
}

/** Whether a number before the part at `i` counts parts, not classes or the duration it follows. */
function countsParts(list: string[], i: number, n: number): boolean {
  // "one" is as often "a": it is a count only of one part, "one long climb", not "one 30 min hill repeats"
  if (n === 1) return w.SINGULAR_PARTS.has(list[i] ?? '') && !w.REPEATS.has(list[i + 1] ?? '') && !describesClass(list, i)
  // "a 3 climb class" has three, "two backpass" and "two hill classes" do not say
  return !isClassCompound(list[i] ?? '') && !w.CLASS_PLURALS.has(list[i + 1] ?? '')
}

/** The number directly before the part at `i`: "three big climbs", "8 x 30 sec sprints". */
function countBefore(list: string[], i: number): Counted | null {
  let j = i - 1
  while (w.ADJECTIVES.has(list[j] ?? '') && j > i - 4) j -= 1
  if (isTimes(list[j]) || list[j] === 'st' || list[j] === 'stk') j -= 1
  const duration = isUnit(list[j] ?? '')
  // "three 5 min climbs" and "8 x 30 sec sprints" count; "20 min sprints" does not
  if (duration) {
    if (numberAt(list, j - 1) === null) return null
    j -= isTimes(list[j - 2]) ? 3 : 2
  }
  // sv "ett", da "et" are also "a": before a duration it is the duration's ("ett 30 minuters pass")
  const article = w.ARTICLES.has(list[j] ?? '')
  const n = article ? (duration ? null : 1) : countAt(list, j)
  return n !== null && countsParts(list, i, n) ? { n, numbered: !article } : null
}

/** "sprints: 8", "sprints x 8". */
function countAfter(list: string[], i: number): Counted | null {
  const link = list[i + 1]
  if (!isTimes(link) && link !== COLON) return null
  const after = list[i + 3]
  return after === undefined || isTimes(after) ? numbered(numberAt(list, i + 2)) : null
}

/** "sprint finish", "spurt på slutet", "sprint at the end". */
const atTheEnd = (list: string[], i: number) => list.slice(i + 1, i + 4).some((token) => w.END_WORDS.has(token))

interface Said {
  counts: Set<number>
  wanted: boolean
  refused: boolean
}

/** What one clause says of the parts, and what it leaves unread. */
function sayClause({ words, sound, plain, refused, unsure }: Clause): Map<Topic, Said | null> {
  const out = new Map<Topic, Said | null>()
  const at = (topic: Topic): Said => {
    const said = out.get(topic) ?? { counts: new Set<number>(), wanted: false, refused: false }
    out.set(topic, said)
    return said
  }
  const repeats = words.some((token) => w.BLOCKS.has(token))
  words.forEach((token, i) => {
    const finish = w.FINISH_WORDS.has(token)
    const kind = finish ? null : kindOf(token)
    const topic: Topic | null = finish ? 'finish' : kind
    if (topic === null) return
    const counted = kind === null || repeats ? null : (countBefore(words, i) ?? countAfter(words, i))
    // only a number says enough in a clause with unknown words
    if (!sound || unsure.has(i) || (!plain && !(counted?.numbered && !refused.has(i)))) {
      out.set(topic, null)
      return
    }
    if (refused.has(i)) {
      at(topic).refused = true
      return
    }
    const count = counted?.n ?? null
    if (count === 0) at(topic).refused = true
    else if (kind === 'sprints' && atTheEnd(words, i) && (count === null || count === 1)) at('finish').wanted = true
    else {
      const said = at(topic)
      said.wanted = true
      if (count !== null && kind !== null) said.counts.add(Math.min(Math.max(Math.round(count), 1), MAX_COUNT[kind]))
    }
  })
  return out
}

/** Two clauses of a topic together. A doubtful one (null) is forgotten by a later plain one. */
function both(before: Said | null | undefined, after: Said): Said {
  if (!before) return after
  return {
    counts: new Set([...before.counts, ...after.counts]),
    wanted: before.wanted || after.wanted,
    refused: before.refused || after.refused,
  }
}

export function readParts(clauses: Clause[]): Partial<Record<w.PartKind, Count>> & { finish?: true } {
  const said = new Map<Topic, Said | null>()
  for (const clause of clauses) {
    for (const [topic, next] of sayClause(clause)) said.set(topic, next === null ? null : both(said.get(topic), next))
  }
  const out: Partial<Record<w.PartKind, Count>> & { finish?: true } = {}
  const finish = said.get('finish')
  if (finish?.wanted && !finish.refused) out.finish = true
  for (const kind of PART_KINDS) {
    const parts = said.get(kind)
    // asked for and refused in one text: unread
    if (!parts || parts.wanted === parts.refused) continue
    const [only] = parts.counts
    out[kind] = parts.refused ? 0 : parts.counts.size === 1 && only !== undefined ? only : 'some'
  }
  return out
}
