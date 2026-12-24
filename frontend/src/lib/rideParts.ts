// The climbs, sprints and intervals the words name, and what they deny. Pure.

import { BREAK, numberAt, RANGE } from './rideTokens'
import type { Count } from './rideRead'
import * as w from './rideWords'

export const MAX_COUNT: Record<w.PartKind, number> = { climbs: 10, sprints: 20, intervals: 20 }

const KINDS: readonly w.PartKind[] = ['climbs', 'sprints', 'intervals']

export function kindOf(token: string): w.PartKind | null {
  return (
    KINDS.find((kind) => w.PART_WORDS[kind].has(token) || w.PART_PREFIXES[kind].some((start) => token.startsWith(start))) ?? null
  )
}

/** "no sprints", "inga stora backar": a negator before `i`, over fillers and other part words only. */
export function denied(list: string[], i: number): boolean {
  for (let j = i - 1; j >= Math.max(i - 4, 0); j -= 1) {
    const token = list[j] ?? ''
    if (w.NEGATORS.has(token)) return true
    // "utan backar och spurter": "and" carries a denial only from one part word to the next
    if (w.AND.has(token) && kindOf(list[j - 1] ?? '') !== null) continue
    if (w.HEDGES.has(token) || !(w.NEGATION_FILLERS.has(token) || kindOf(token) !== null)) return false
  }
  return false
}

const SETS = /^(x|×|sets?|blocks?|rounds?|omgångar|omgange)$/
const CLASS_WORDS = /^(class|session|ride|workout|run|pass|hold|klass|tur)$/

const isUnit = (token: string) => w.MINUTE_UNITS.has(token) || w.SECOND_UNITS.has(token) || w.HOUR_UNITS.has(token)

/** The first number of "5-7" at its second. */
function lowEnd(list: string[], i: number): number | null {
  const link = list[i - 1]
  const low = link === RANGE || link === 'to' || link === 'till' || link === 'til' ? numberAt(list, i - 2) : null
  return low ?? numberAt(list, i)
}

/** The number that counts the part word at `i`: "three big climbs", "8 x 30 sec sprints". */
function countBefore(list: string[], i: number): number | null {
  let skipped = 0
  for (let j = i - 1; j >= 0 && skipped < 3; j -= 1) {
    const token = list[j] ?? ''
    if (token === BREAK || w.COUNT_STOPS.has(token) || kindOf(token) !== null) return null
    if (isUnit(token)) {
      // "8 x 30 sec sprints" counts eight; "20 min sprints" counts none
      const before = list[j - 2] === 'x' || list[j - 2] === '×' ? j - 3 : j - 2
      return numberAt(list, j - 1) === null ? null : lowEnd(list, before)
    }
    const number = numberAt(list, j)
    if (number !== null) {
      // a zone's number, or the repetitions inside "3 sets of 4", is not the class's count
      const set = SETS.test(list[j - 1] ?? '') || SETS.test(list[j - 2] ?? '')
      return set || ['zone', 'zon'].includes(list[j - 1] ?? '') ? null : lowEnd(list, j)
    }
    // "a climb" is one; "a hill session" is not a count
    if (w.ARTICLES.has(token)) {
      // "every 10 min a sprint" is many; "a sprinter" is a person
      const many = list.slice(Math.max(j - 5, 0), j).some((word) => w.EACH.has(word))
      return many || list[i] === 'sprinter' || CLASS_WORDS.test(list[i + 1] ?? '') ? null : 1
    }
    if (token !== 'x' && token !== '×') skipped += 1
  }
  return null
}

/** "sprint finish", "spurt på slutet", "sprint at the end". */
function atTheEnd(list: string[], i: number): boolean {
  const after = list.slice(i + 1, i + 4)
  const stop = after.indexOf(BREAK)
  return (stop < 0 ? after : after.slice(0, stop)).some((token) => w.END_WORDS.has(token))
}

export function readParts(list: string[]): Partial<Record<w.PartKind, Count>> & { finish?: true } {
  const out: Partial<Record<w.PartKind, Count>> & { finish?: true } = {}
  const counts: Partial<Record<w.PartKind, number>> = {}
  const named = new Set<w.PartKind>()
  const refused = new Set<w.PartKind>()
  list.forEach((token, i) => {
    if (w.FINISH_WORDS.has(token)) {
      if (!denied(list, i)) out.finish = true
      return
    }
    const kind = kindOf(token)
    if (kind === null) return
    const count = countBefore(list, i)
    if ((count === null && denied(list, i)) || count === 0 || (count !== null && w.NEGATORS.has(list[i - 2] ?? ''))) {
      refused.add(kind)
    } else if (kind === 'sprints' && atTheEnd(list, i) && (count === null || count === 1)) {
      out.finish = true
    } else {
      named.add(kind)
      if (count !== null) counts[kind] = Math.max(counts[kind] ?? 0, Math.min(Math.max(Math.round(count), 1), MAX_COUNT[kind]))
    }
  })
  for (const kind of KINDS) {
    if (named.has(kind)) out[kind] = counts[kind] ?? 'some'
    else if (refused.has(kind)) out[kind] = 0
  }
  return out
}
