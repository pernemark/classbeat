// The class length the words give, in minutes. Pure.

import { kindOf } from './rideParts'
import { isBreak, numberAt, RANGE } from './rideTokens'
import * as w from './rideWords'

/** The backend's class lengths (`Brief.length_min`). */
export const MIN_LENGTH = 10
export const MAX_LENGTH = 180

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
  if (number !== null && word(1) === 'm' && number <= MAX_LENGTH && kindOf(word(2)) === null && !w.REPEATS.has(word(2))) return span(number, 2)
  return null
}

/** The token `n` places before or after a span, not reaching across a break. */
function near(list: string[], from: number, step: 1 | -1, reach: number): string[] {
  const out: string[] = []
  for (let n = 0; n < reach; n += 1) {
    const token = list[from + step * n]
    if (token === undefined || isBreak(token)) break
    out.push(token)
  }
  return out
}

/** A warm-up, an interval or a slice of the class, not the class. */
function isPart(list: string[], { start, end }: Span): boolean {
  const before = near(list, start - 1, -1, 3)
  const [first = '', second = ''] = before
  if (first === 'x' || first === '×') return true
  if (w.SLICE.has(first) || (w.OF.has(first) && Object.values(w.PART_WORDS).some((words) => words.has(second)))) return true
  const after = near(list, end, 1, 2)
  return isOneOfThem(first, after) || [...before, ...after].some((token) => w.PART_OF_CLASS.has(token))
}

/** "a 15 minute climb", "three 15 minute climbs": the length of parts. "20 min sprints" is not. */
function isOneOfThem(before: string, [noun = '', next = '']: string[]): boolean {
  if (kindOf(noun) === null || w.CLASS_WORDS.has(next)) return false
  if (w.ARTICLES.has(before)) return w.SINGULAR_PARTS.has(noun)
  return (numberAt([before], 0) ?? 0) >= 2
}

/** "a 45 minute ride", "make it 45 minutes", "ett pass på 45 minuter": the class's own length. */
function isTheClass(list: string[], { start, end }: Span): boolean {
  const [first = '', second = ''] = near(list, start - 1, -1, 2)
  if ((w.IT.has(first) && w.MAKE.has(second)) || (w.OF.has(first) && w.CLASS_WORDS.has(second))) return true
  return near(list, end, 1, 2).some((token) => w.CLASS_WORDS.has(token))
}

/**
 * The class's length, within the backend's bounds. Parts are left out (under `MIN_LENGTH` is one).
 * Of two different lengths the one said to be the class's wins; with no such one, null: the sketch
 * assumes. A range counts as its lower end.
 */
export function readLength(list: string[]): number | null {
  const all = new Set<number>()
  const ofClass = new Set<number>()
  for (let i = 0; i < list.length; i += 1) {
    const span = spanAt(list, i)
    if (span === null) continue
    let { minutes } = span
    let { start } = span
    const link = list[start - 1] ?? ''
    const low = numberAt(list, start - 2)
    if (low !== null && low < minutes && (link === RANGE || link === 'to' || link === 'till' || link === 'til')) {
      minutes = low
      start -= 2
    }
    const whole = { ...span, start }
    if (minutes >= MIN_LENGTH && !isPart(list, whole)) {
      const length = Math.min(Math.round(minutes), MAX_LENGTH)
      all.add(length)
      if (isTheClass(list, whole)) ofClass.add(length)
    }
    i = span.end - 1
  }
  const [only] = all.size === 1 ? all : ofClass.size === 1 ? ofClass : []
  return only ?? null
}
