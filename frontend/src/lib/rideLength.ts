// The class length the words give, in minutes. Pure.

import { BREAK, numberAt, RANGE } from './rideTokens'
import { AND, ARTICLES, HALF, HOUR_UNITS, MINUTE_UNITS, OF, PART_OF_CLASS, PART_WORDS, QUARTER, SLICE } from './rideWords'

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
  if (word(0) === 'halvanden' || word(0) === 'halvannan') return HOUR_UNITS.has(word(1)) ? span(90, 2) : null
  if (HALF.has(word(0))) {
    if (HOUR_UNITS.has(word(1))) return span(30, 2)
    return ARTICLES.has(word(1)) && HOUR_UNITS.has(word(2)) ? span(30, 3) : null
  }
  if (QUARTER.has(word(0)) && word(1) === 'of' && HOUR_UNITS.has(word(3))) return span(15, 4)

  const number = numberAt(list, i)
  const value = number ?? (ARTICLES.has(word(0)) ? 1 : null)
  if (value === null) return null
  if (QUARTER.has(word(1))) {
    const hour = word(2) === 'of' && HOUR_UNITS.has(word(4))
    return span(15 * value, hour ? 5 : 2)
  }
  // "one and a half hours", "en och en halv timme"
  if (AND.has(word(1)) && ARTICLES.has(word(2)) && HALF.has(word(3)) && HOUR_UNITS.has(word(4))) return span(value * 60 + 30, 5)
  if (HOUR_UNITS.has(word(1)) && !word(2).startsWith('trial')) {
    if (AND.has(word(2)) && ARTICLES.has(word(3))) {
      if (HALF.has(word(4))) return span(value * 60 + 30, 5)
      if (QUARTER.has(word(4))) return span(value * 60 + 15, 5)
    }
    const skip = AND.has(word(2)) ? 3 : 2
    const rest = numberAt(list, i + skip)
    if (rest !== null && rest < 60 && (MINUTE_UNITS.has(word(skip + 1)) || word(1) === 'h')) {
      return span(value * 60 + rest, skip + (MINUTE_UNITS.has(word(skip + 1)) ? 2 : 1))
    }
    return span(value * 60, 2)
  }
  if (number !== null && MINUTE_UNITS.has(word(1))) return span(number, 2)
  return null
}

/** The token `n` places before or after a span, not reaching across a break. */
function near(list: string[], from: number, step: 1 | -1, reach: number): string[] {
  const out: string[] = []
  for (let n = 0; n < reach; n += 1) {
    const token = list[from + step * n]
    if (token === undefined || token === BREAK) break
    out.push(token)
  }
  return out
}

/** A warm-up, an interval or a slice of the class, not the class. */
function isPart(list: string[], { start, end }: Span): boolean {
  const before = near(list, start - 1, -1, 3)
  const [first = '', second = ''] = before
  if (first === 'x' || first === '×') return true
  if (SLICE.has(first) || (OF.has(first) && Object.values(PART_WORDS).some((words) => words.has(second)))) return true
  return [...before, ...near(list, end, 1, 2)].some((token) => PART_OF_CLASS.has(token))
}

/**
 * The longest length that is not a part's, within the backend's bounds; null when there is none
 * (under `MIN_LENGTH` is a part's length). A range counts as its lower end.
 */
export function readLength(list: string[]): number | null {
  let best: number | null = null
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
    if (minutes >= MIN_LENGTH && !isPart(list, { ...span, start })) best = Math.max(best ?? 0, Math.min(Math.round(minutes), MAX_LENGTH))
    i = span.end - 1
  }
  return best
}
