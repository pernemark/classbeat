// How many climbs, sprints or intervals the words beside a part's name say. Pure.

import { groupsIn, isRepeated, isTimes } from './rideGroup'
import { isClassCompound } from './rideKnown'
import { COLON, lowEnd, numberAt } from './rideTokens'
import * as w from './rideWords'

const isUnit = (token: string) => token === 'm' || w.MINUTE_UNITS.has(token) || w.SECOND_UNITS.has(token) || w.HOUR_UNITS.has(token)

/** The count a number at `i` says; a range says some, no one number, and a zone is none. */
function countAt(list: string[], i: number): number | 'some' | null {
  const number = numberAt(list, i)
  const link = list[i - 1] ?? ''
  if (number === null || link === 'zone' || link === 'zon') return null
  // "3 to 4", and sv "tre fyra backar"
  return lowEnd(list, i) !== null || numberAt(list, i - 1) === number - 1 ? 'some' : number
}

/** A count, and whether a number says it ("a climb" is one, but only a word). */
export interface Counted {
  n: number | 'some'
  numbered: boolean
  /** The word that says it, when a number does. */
  by?: number
}

const numbered = (n: number | null, by: number): Counted | null => (n === null ? null : { n, numbered: true, by })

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
  // "3 x 4 sprints", "3 times 4 sprints"
  if (numberAt(list, j) !== null && (isTimes(list[j - 1]) || list[j - 1] === 'times')) return { n: 'some', numbered: true }
  const n = article ? (duration ? null : 1) : countAt(list, j)
  if (n === 'some') return { n, numbered: true }
  return n !== null && countsParts(list, i, n) ? { n, numbered: !article, by: j } : null
}

/** "sprints: 8", "sprints x 8". */
function countAfter(list: string[], i: number): Counted | null {
  const link = list[i + 1]
  if (!isTimes(link) && link !== COLON) return null
  const after = list[i + 3]
  return after === undefined || isTimes(after) ? numbered(numberAt(list, i + 2), i + 2) : null
}

/** What the clause counts at each part: its number, or "some" for a number inside a group. */
export function counter(list: string[]): (i: number) => Counted | null {
  const group = Math.min(...groupsIn(list), Infinity)
  return (i) => {
    const before = countBefore(list, i)
    const counted = before ?? countAfter(list, i)
    if (counted === null || counted.n === 0) return counted
    // "3 sets with 2 climbs and 4 sprints": all that follows is in the group
    const grouped = i > group || (before !== null && isRepeated(list, i + 1))
    return grouped ? { ...counted, n: 'some' } : counted
  }
}
