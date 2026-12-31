// Correcting what was read by changing the words (#1662): the request stays the only truth, and the
// instructor's words stay theirs. A number is written in the place of a number where the noun beside it
// still agrees; everything else is said in a plain sentence at the end (`rideSaid`), so that the words read
// well to the instructor and to the model. An edit is given only when the reader then reads the wanted
// value and everything else as before. Pure.

import type { Field } from './rideListed'
import { lastSentence } from './rideOrder'
import { readPlaces, readRide, type Read, type RideReading } from './rideRead'
import { sentenceFor, type CorrectLocale, type Value } from './rideSaid'
import { MAX_CHARS, type Place } from './rideTokens'

export type { CorrectLocale, Value }

const isWanted = (read: RideReading, field: Field, value: Value): boolean => {
  if (field === 'music') return read.music === 'named'
  if (field === 'sport') return read.sport === value
  if (value === null) return read[field] === undefined || read[field] === 0
  return read[field] === value
}

/** Every other thing read is as it was. */
function restKept(before: RideReading, after: RideReading, field: Field): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof RideReading)[])
  keys.delete(field)
  return [...keys].every((key) => before[key] === after[key])
}

const replaced = (text: string, [from, to]: Place, insert: string) => `${text.slice(0, from)}${insert}${text.slice(to)}`

/** "an 80", "an eleven": the numbers English says "an" before. */
const saysAn = (number: string) => /^(8|1[18](?!\d)|eight|eleven)/i.test(number)

/** The words with the number itself changed, or null where that would not read well. */
function numberInPlace(text: string, read: Read, field: Field, value: Value): string | null {
  if (field !== 'length' && field !== 'climbs' && field !== 'sprints' && field !== 'intervals') return null
  const places = read.mentions[field] ?? []
  const [place] = places
  const was = read.reading[field]
  // one place says it, and the noun is a plural before and after
  if (places.length !== 1 || !place || typeof was !== 'number' || was < 2 || typeof value !== 'number' || value < 2) return null
  const old = text.slice(...place)
  if (!/^[\p{L}\p{M}\d\s\p{Pd}]+$/u.test(old)) return null
  const article = /(?:^|[^\p{L}])(an?)\s+$/iu.exec(text.slice(0, place[0]))?.[1]
  if (article !== undefined && saysAn(old) !== saysAn(String(value))) return null
  return replaced(text, place, String(value))
}

/** The sentence added after everything, so that it stands by itself. */
function appended(text: string, sentence: string): string {
  if (text.trim() === '' || /(\n|[.!?][^\S\n]+)[^\S\n]*$/.test(text)) return `${text}${sentence}`
  if (/[.!?]$/.test(text)) return `${text} ${sentence}`
  // after a comma or a space only a new line keeps every character and still starts a sentence
  return /[\s,;:]$/.test(text) ? `${text}\n${sentence}` : `${text}. ${sentence}`
}

/** The text without our sentence and the one space that set it apart. */
function without(text: string, [from, to]: Place): string {
  const after = /^[^\S\n]/.test(text.slice(to)) || (text[to] === '\n' && (from === 0 || text[from - 1] === '\n'))
  if (after) return replaced(text, [from, to + 1], '')
  return replaced(text, [from > 0 && /\s/.test(text[from - 1]!) ? from - 1 : from, to], '')
}

/** The edits to try, the best first. */
function* edits(text: string, before: Read, field: Field, value: Value, locale: CorrectLocale): Generator<string> {
  const sentence = sentenceFor(locale, field, value)
  const own = lastSentence(before.clauses, field)
  if (own === null) {
    const number = numberInPlace(text, before, field, value)
    if (number !== null) yield number
  } else if (sentence !== null) {
    // the words are read in order: ours is moved below what was written about the field after it
    yield own.answered ? appended(without(text, own.at), sentence) : replaced(text, own.at, sentence)
  }
  if (sentence === null) return
  yield appended(text, sentence)
  // "a run, no" takes the run back only while nothing is wished after it: then the ride is said too.
  if (field !== 'sport' && before.reading.sport === 'cycling') yield appended(appended(text, sentence), sentenceFor(locale, 'sport', 'cycling')!)
}

/** The text with the field read as `value` (null: not read at all, or none), or null when no edit does it. */
export function correctWords(text: string, field: Field, value: Value, locale: CorrectLocale): string | null {
  const before = readPlaces(text)
  for (const next of edits(text, before, field, value, locale)) {
    if (next === text || next.length > MAX_CHARS) continue
    const after = readRide(next)
    if (isWanted(after, field, value) && restKept(before.reading, after, field)) return next
  }
  return null
}

/** The one stretch that differs: replacing `[start, end)` of `from` with `insert` gives `to`. */
export function editBetween(from: string, to: string): { start: number; end: number; insert: string } {
  const most = Math.min(from.length, to.length)
  let start = 0
  while (start < most && from[start] === to[start]) start += 1
  let tail = 0
  while (tail < most - start && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail += 1
  return { start, end: from.length - tail, insert: to.slice(start, to.length - tail) }
}
