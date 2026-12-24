// Groups: "3 sets of 4 sprints" is not four sprints. Told by the structure, not by the noun, so an
// invented one ("3 flurbs of 4 sprints") reads the same. A duration, a class and another part are
// no groups: "45 min with 3 climbs", "a 6:30 class with 3 climbs", "3 climbs with 4 sprints". Pure.

import { kindOf } from './rideKnown'
import { WHEN } from './rideNeutral'
import { spanAt } from './rideSpan'
import { COLON, numberAt, RANGE } from './rideTokens'
import * as w from './rideWords'

export const isTimes = (token: string | undefined) => token === 'x' || token === '×'

/** How many words may name the thing counted: "3 really hard flurbs". */
const NOUN = 3

const isLink = (token: string) => isTimes(token) || token === COLON || w.GROUP_LINKS.has(token)

/** More than one, said at `i`. Danish "to" is two only where the caller knows the text is not English. */
const isMany = (list: string[], i: number, danish: boolean) =>
  (numberAt(list, i) ?? 0) >= 2 || w.SEVERAL.has(list[i] ?? '') || (danish && list[i] === 'to')

/** Where the things of the group counted at `i` begin ("3 flurbs of | 4 sprints"), or null. */
function groupAt(list: string[], i: number): number | null {
  const word = (n: number) => list[n] ?? ''
  if (word(i - 1) === 'zone' || word(i - 1) === 'zon') return null
  if (spanAt(list, i) !== null || w.SECOND_UNITS.has(word(i + 1))) return null // "45 min", "80s rock"
  if (!isMany(list, i, true)) return null
  let at = i + 1
  if (w.SEVERAL.has(word(i)) && word(at) === 'of') at += 1 // "a couple of sets"
  // "three 10 minute flurbs", "3 x 10 min": a length of each
  const each = spanAt(list, isTimes(word(at)) ? at + 1 : at)
  if (each !== null && !w.ARTICLES.has(word(each.start))) at = each.end
  const from = at
  while (at < list.length && at - from < NOUN && !isLink(word(at)) && numberAt(list, at) === null) {
    const token = word(at)
    if (token === RANGE || kindOf(token) !== null || w.CLASS_WORDS.has(token) || WHEN.has(token) || w.NEW_PHRASE.has(token) || w.AND.has(token)) return null
    at += 1
  }
  if (at === from && each === null) return null
  if (word(i) === 'to' && !w.DANISH_LINKS.has(word(at))) return null // "I want to spin with 4 climbs"
  if (isLink(word(at))) return at + 1
  // "3 flurbs 4 sprints", not "12 riders 45 min"
  return at === from + 1 && numberAt(list, at) !== null && spanAt(list, at) === null ? at : null
}

/** The places where the things of a group begin. */
export function groupsIn(list: string[]): number[] {
  return list.map((_, i) => groupAt(list, i)).filter((at) => at !== null)
}

/** The group follows what ends before `at`: "4 sprints | in 3 flurbs", "| x 3", "| 3 times", "| per flurb". */
export function isRepeated(list: string[], at: number): boolean {
  const word = (n: number) => list[at + n] ?? ''
  if (w.PER.has(word(0))) return !w.CLASS_WORDS.has(word(1))
  if (word(1) === 'times' && isMany(list, at, false)) return true
  const times = isTimes(word(0))
  if (!times && !w.WITHIN.has(word(0))) return false
  const many = at + (['the', 'my', 'all', 'de', 'alla', 'alle'].includes(word(1)) ? 2 : 1)
  if (!isMany(list, many, word(0) !== 'in') || spanAt(list, many) !== null) return false
  const noun = list[many + 1] ?? ''
  return times || (noun !== '' && kindOf(noun) === null && !WHEN.has(noun))
}

/** "3 climbs in the first half and 3 in the second": a number that counts a part named elsewhere. */
export function countsUnnamed(list: string[]): boolean {
  return list.some((token, i) => {
    if (numberAt(list, i) === null && !w.ARTICLES.has(token)) return false
    const next = list[i + 1]
    if (w.AND.has(list[i - 1] ?? '') && next === undefined) return true
    if (i > 0 && !w.AND.has(list[i - 1] ?? '')) return false
    return next !== undefined && w.PLACE.has(next) && numberAt(list, i + 2) === null
  })
}
