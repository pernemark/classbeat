// The durations written in the words, in minutes: "45 min", "an hour and a half", "en halvtimme". Pure.
// "An" and "one" are a number here only before an hour or a quarter of one; what else they stand
// before ("one time", "a timer", "a quarter of the class") is no duration.

import { kindOf } from './rideKnown'
import { lowEnd, numberAt } from './rideTokens'
import * as w from './rideWords'

/** The backend's longest class (`Brief.length_min`). */
export const MAX_LENGTH = 180

export interface Span {
  minutes: number
  start: number
  end: number
  /** "30 to 45": which of the two is meant is not said, so it is no length. */
  range?: true
}

/**
 * Danish hour words that English also has, only as Danish writes them: "en time", "1 time", "en
 * times pas", "to timer"; not "one time", "a time slot", "three times", "a timer".
 */
function isHour(before: string, value: number, unit: string): boolean {
  if (unit === 'time' || unit === 'times') return before !== 'a' && before !== 'an' && before !== 'one' && (unit === 'time' || value < 2)
  if (unit === 'timer' || unit === 'timers') return value > 1
  return w.HOUR_UNITS.has(unit)
}

/** A length written from `i`, or null. */
export function spanAt(list: string[], i: number): Span | null {
  const word = (n: number) => list[i + n] ?? ''
  const span = (minutes: number, used: number): Span => ({ minutes, start: i, end: i + used })
  // "a half hour", "en halvtimme": the article says no more
  if (w.ARTICLES.has(word(0)) && (w.HALF.has(word(1)) || /^(halv|trekvart)/.test(word(1)))) {
    const half = spanAt(list, i + 1)
    return half && { ...half, start: i }
  }
  if (/^halv(timme|time|timmes|times)$/.test(word(0))) return span(30, 1)
  if (/^trekvart/.test(word(0))) return w.OF_WHOLE.has(word(1)) ? null : span(45, 1)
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
    // "a quarter of the class", "en kvart av passet"
    if (w.OF_WHOLE.has(word(2)) && !hour) return null
    return span(15 * value, hour ? 5 : 2)
  }
  // "one and a half hours", "en och en halv timme"
  if (w.AND.has(word(1)) && w.ARTICLES.has(word(2)) && w.HALF.has(word(3)) && w.HOUR_UNITS.has(word(4))) return span(value * 60 + 30, 5)
  if (isHour(word(0), value, word(1)) && !word(2).startsWith('trial')) {
    if (w.AND.has(word(2)) && w.ARTICLES.has(word(3))) {
      if (w.HALF.has(word(4))) return span(value * 60 + 30, 5)
      if (w.QUARTER.has(word(4))) return span(value * 60 + 15, 5)
    }
    const skip = w.AND.has(word(2)) ? 3 : 2
    const rest = numberAt(list, i + skip)
    const unit = w.MINUTE_UNITS.has(word(skip + 1)) || word(skip + 1) === 'm'
    // "1h30"; not "1 h ett backpass", "1h 3 climbs"
    if (rest !== null && rest < 60 && (unit || (word(1) === 'h' && /^\d\d$/.test(word(skip))))) {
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

/** Every length written in the clause; a range is marked as one. */
export function spans(list: string[]): Span[] {
  const out: Span[] = []
  for (let i = 0; i < list.length; i += 1) {
    const span = spanAt(list, i)
    if (span === null) continue
    const low = lowEnd(list, i)
    const last = out.at(-1)
    // "30 min to 45 min": both ends are a length of their own
    const ends = last !== undefined && last.end === i - 1 && w.RANGE_LINKS.has(list[i - 1] ?? '')
    if (ends && last.minutes < span.minutes) out[out.length - 1] = { ...last, end: span.end, range: true }
    else out.push(low !== null && low < span.minutes ? { minutes: low, start: i - 2, end: span.end, range: true } : span)
    i = span.end - 1
  }
  return out
}
