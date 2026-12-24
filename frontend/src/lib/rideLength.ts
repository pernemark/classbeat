// The class length the words give, in minutes. Pure.

import { kindOf, type Clause } from './rideClause'
import { numberAt, RANGE } from './rideTokens'
import { WHEN, WISH } from './rideNeutral'
import * as w from './rideWords'

/** The backend's class lengths (`Brief.length_min`). */
export const MIN_LENGTH = 10
export const MAX_LENGTH = 180
/** Beside unknown words a shorter time is more likely something else ("stretch for 10 minutes"). */
const MIN_UNPLAIN = 20

interface Span {
  minutes: number
  start: number
  end: number
}

/** A length written from `i`, or null. */
function spanAt(list: string[], i: number): Span | null {
  const word = (n: number) => list[i + n] ?? ''
  const span = (minutes: number, used: number): Span => ({ minutes, start: i, end: i + used })
  if (/^halv(timme|time|timmes|times)$/.test(word(0))) return span(30, 1)
  if (/^trekvart/.test(word(0))) return span(45, 1)
  if (word(0) === 'halvanden' || word(0) === 'halvannan') return w.HOUR_UNITS.has(word(1)) ? span(90, 2) : null
  if (w.HALF.has(word(0))) {
    if (w.HOUR_UNITS.has(word(1))) return span(30, 2)
    return w.ARTICLES.has(word(1)) && w.HOUR_UNITS.has(word(2)) ? span(30, 3) : null
  }
  if (w.QUARTER.has(word(0)) && word(1) === 'of' && w.HOUR_UNITS.has(word(3))) return span(15, 4)

  const number = numberAt(list, i)
  const value = number ?? (w.ARTICLES.has(word(0)) ? 1 : null)
  if (value === null) return null
  if (w.QUARTER.has(word(1))) {
    const hour = word(2) === 'of' && w.HOUR_UNITS.has(word(4))
    return span(15 * value, hour ? 5 : 2)
  }
  // "one and a half hours", "en och en halv timme"
  if (w.AND.has(word(1)) && w.ARTICLES.has(word(2)) && w.HALF.has(word(3)) && w.HOUR_UNITS.has(word(4))) return span(value * 60 + 30, 5)
  if (w.HOUR_UNITS.has(word(1)) && !word(2).startsWith('trial')) {
    if (w.AND.has(word(2)) && w.ARTICLES.has(word(3))) {
      if (w.HALF.has(word(4))) return span(value * 60 + 30, 5)
      if (w.QUARTER.has(word(4))) return span(value * 60 + 15, 5)
    }
    const skip = w.AND.has(word(2)) ? 3 : 2
    const rest = numberAt(list, i + skip)
    const unit = w.MINUTE_UNITS.has(word(skip + 1)) || word(skip + 1) === 'm'
    if (rest !== null && rest < 60 && (unit || word(1) === 'h')) {
      return span(value * 60 + rest, skip + (unit ? 2 : 1))
    }
    return span(value * 60, 2)
  }
  if (number !== null && w.MINUTE_UNITS.has(word(1))) return span(number, 2)
  // "30 sec" is a duration too; "90s pop" is not
  if (number !== null && w.SECOND_UNITS.has(word(1)) && !w.MUSIC_WORDS.has(word(2))) return span(number / 60, 2)
  if (number !== null && word(1) === 'm' && number <= MAX_LENGTH && kindOf(word(2)) === null && !w.REPEATS.has(word(2))) return span(number, 2)
  return null
}

/** The token `n` places before or after a span, not reaching across a break. */
function near(list: string[], from: number, step: 1 | -1, reach: number): string[] {
  const out: string[] = []
  for (let n = 0; n < reach; n += 1) {
    const token = list[from + step * n]
    if (token === undefined) break
    out.push(token)
  }
  return out
}

/** A warm-up, an interval or a slice of the class, not the class. */
function isPart(list: string[], { start, end }: Span): boolean {
  const before = near(list, start - 1, -1, 3)
  const [first = '', second = ''] = before
  if (first === 'x' || first === '×') return true
  if (w.OF.has(first) && kindOf(second) !== null) return true
  const after = near(list, end, 1, 2)
  return isOneOfThem(first, after) || [...before, ...after].some((token) => w.PART_OF_CLASS.has(token))
}

/** "a 15 minute climb", "three 15 minute climbs": the length of parts. "20 min sprints" is not. */
function isOneOfThem(before: string, [noun = '', next = '']: string[]): boolean {
  if (kindOf(noun) === null || w.CLASS_WORDS.has(next)) return false
  if (w.ARTICLES.has(before)) return w.SINGULAR_PARTS.has(noun)
  return (numberAt([before], 0) ?? 0) >= 2
}

const isCompound = (token: string) => Object.values(w.PART_PREFIXES).some((starts) => starts.some((start) => token.startsWith(start)))

/**
 * The clause ties the length to the class: "a 45 minute ride", "make it 45 minutes", "ett pass på
 * 45 minuter", "20 min sprintpass"; or, from 20 minutes on, it opens the clause (wish words aside) and goes on "with"
 * or names the parts ("30 minute intervals", "20 min sprints").
 */
function isTheClass(list: string[], { start, end, minutes }: Span): boolean {
  const [first = '', second = ''] = near(list, start - 1, -1, 2)
  if ((w.IT.has(first) && w.MAKE.has(second)) || (w.OF.has(first) && w.CLASS_WORDS.has(second))) return true
  if (near(list, end, 1, 2).some((token) => w.CLASS_WORDS.has(token) || isCompound(token))) return true
  const opens = list.slice(0, start).every((token) => WISH.has(token)) // "we want 45 min with 3 climbs"
  // "45 minutes today with three climbs"
  const next = list.slice(end).find((token) => token !== 'i' && !WHEN.has(token)) ?? ''
  return opens && minutes >= 20 && (next === 'with' || next === 'med' || (kindOf(next) !== null && !w.SINGULAR_PARTS.has(next)))
}

/** Every length written in the clause, a range counting as its lower end. */
function spans(list: string[]): Span[] {
  const out: Span[] = []
  for (let i = 0; i < list.length; i += 1) {
    const span = spanAt(list, i)
    if (span === null) continue
    const link = list[i - 1] ?? ''
    const low = numberAt(list, i - 2)
    const range = low !== null && low < span.minutes && (link === RANGE || link === 'to' || link === 'till' || link === 'til')
    out.push(range ? { minutes: low, start: i - 2, end: span.end } : span)
    i = span.end - 1
  }
  return out
}

/** A part word that is not refused, or a block word: a lone length beside it may be a part's. */
const hasParts = ({ words, refused }: Clause) =>
  words.some((token, i) => (kindOf(token) !== null && !refused.has(i)) || w.BLOCKS.has(token) || w.PART_OF_CLASS.has(token))

const TODAY = new Set(['today', 'tonight', 'now', 'idag', 'ikväll', 'nu', 'dag', 'i'])

/** "but today 45": a number on its own, which the length would be chosen over. */
function isRival({ words }: Clause): boolean {
  const rest = words.filter((token) => !TODAY.has(token))
  const only = rest.length === 1 && rest.length < words.length ? numberAt(rest, 0) : null
  return only !== null && only >= MIN_LENGTH && only <= MAX_LENGTH
}

const bounded = (minutes: number) => Math.min(Math.round(minutes), MAX_LENGTH)

/**
 * The class's length, within the backend's bounds: the one a sound clause ties to the class, or the
 * only length in the whole text when its clause is sound and names no part. Else null, and the
 * sketch assumes. Under `MIN_LENGTH` is a part's length.
 */
export function readLength(clauses: Clause[]): number | null {
  const tied = new Set<number>()
  let count = 0
  let lone: number | null = null
  for (const clause of clauses) {
    const parts = hasParts(clause) // once: a clause may hold many lengths
    for (const span of spans(clause.words)) {
      count += 1
      // a doubtful clause takes back what came before it; unknown words leave a short length unread
      if (!clause.sound || (!clause.plain && span.minutes < MIN_UNPLAIN)) {
        tied.clear()
        lone = null
      } else if (span.minutes >= MIN_LENGTH && !isPart(clause.words, span)) {
        if (isTheClass(clause.words, span)) tied.add(bounded(span.minutes))
        else if (!parts) lone = bounded(span.minutes)
      }
    }
  }
  const [only] = tied
  if (tied.size > 0) return tied.size === 1 ? (only ?? null) : null
  return count === 1 && !clauses.some(isRival) ? lone : null
}
