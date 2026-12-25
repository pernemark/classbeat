// Correcting what was read by changing the words (#1662): the request stays the only truth, and the
// instructor's words stay theirs. Only the characters the reader read for the field are changed, and
// only where one place says it; else a plain sentence is added at the end (`rideSaid`). An edit is
// given only when the reader then reads the wanted value and everything else as before. Pure.

import type { Field } from './rideListed'
import type { Mention } from './ridePlaces'
import { readPlaces, readRide, type Read, type RideReading, type Sentence } from './rideRead'
import { sentenceFor, type CorrectLocale, type Value } from './rideSaid'
import { MAX_CHARS, type Place } from './rideTokens'

export type { CorrectLocale, Value }

/** The words that can stand where others stood. */
const WORDS: Record<
  CorrectLocale,
  {
    minutes: string
    counts: Record<'climbs' | 'sprints' | 'intervals', [none: string, one: string, many: string]>
    effort: Record<string, string>
    cycling: string
  }
> = {
  en: {
    minutes: 'minutes',
    counts: {
      climbs: ['no climbs', '1 climb', 'climbs'],
      sprints: ['no sprints', '1 sprint', 'sprints'],
      intervals: ['no intervals', '1 interval', 'intervals'],
    },
    effort: { easy: 'easy', moderate: 'moderate', hard: 'hard' },
    cycling: 'ride',
  },
  sv: {
    minutes: 'minuter',
    counts: {
      climbs: ['inga klättringar', '1 klättring', 'klättringar'],
      sprints: ['inga sprintar', '1 sprint', 'sprintar'],
      intervals: ['inga intervaller', '1 intervall', 'intervaller'],
    },
    effort: { easy: 'lätt', moderate: 'måttligt', hard: 'hårt' },
    cycling: 'cykelpass',
  },
  da: {
    minutes: 'minutter',
    counts: {
      climbs: ['ingen stigninger', '1 stigning', 'stigninger'],
      sprints: ['ingen sprints', '1 sprint', 'sprints'],
      intervals: ['ingen intervaller', '1 interval', 'intervaller'],
    },
    effort: { easy: 'let', moderate: 'moderat', hard: 'hårdt' },
    cycling: 'cykelhold',
  },
}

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

/** The new words with the old ones' first capital. */
function inPlaceOf(text: string, at: Place, insert: string): string {
  const capital = /^\p{Lu}/u.test(text.slice(at[0]))
  return replaced(text, at, capital ? insert.charAt(0).toUpperCase() + insert.slice(1) : insert)
}

/** The ways to write the value into the one place that says the field, the smallest first. */
function* inPlace(text: string, { at, number, close }: Mention, field: Field, value: number | string, locale: CorrectLocale): Generator<string> {
  const words = WORDS[locale]
  switch (field) {
    case 'length':
      if (number !== null) yield replaced(text, number, String(value))
      yield inPlaceOf(text, at, `${String(value)} ${words.minutes}`)
      return
    case 'climbs':
    case 'sprints':
    case 'intervals': {
      const [none, one, many] = words.counts[field]
      const n = Number(value)
      const single = number !== null && /^(1|one|en|ett|et)$/i.test(text.slice(...number))
      // "two big climbs" keeps its adjective: only the number changes
      if (number !== null && n > 1 && !(single && close)) yield replaced(text, number, String(n))
      if (close) yield inPlaceOf(text, at, n === 0 ? none : n === 1 ? one : `${String(n)} ${many}`)
      return
    }
    case 'effort': {
      const next = words.effort[String(value)]!
      // "an easy hour" cannot become "an hard hour", and the article is not ours to change
      const article = locale === 'en' ? /\b(an?) $/i.exec(text.slice(0, at[0]))?.[1] : undefined
      if (article === undefined || (article.length === 2) === /^[aeiou]/.test(next)) yield inPlaceOf(text, at, next)
      return
    }
    case 'sport':
      yield inPlaceOf(text, at, words.cycling)
      return
    default:
  }
}

/** The sentence added after everything, so that it stands by itself. */
function appended(text: string, sentence: string): string {
  if (text.trim() === '' || /(\n|[.!?][^\S\n]+)[^\S\n]*$/.test(text)) return `${text}${sentence}`
  if (/[.!?]$/.test(text)) return `${text} ${sentence}`
  // after a comma or a space only a new line keeps every character and still starts a sentence
  return /[\s,;:]$/.test(text) ? `${text}\n${sentence}` : `${text}. ${sentence}`
}

/** The sentence for this field that stands at the end, with nothing but such sentences after it. */
function ownSentence(text: string, sentences: Sentence[], field: Field): Sentence | undefined {
  let end = text.trimEnd().length
  for (let i = sentences.length - 1; i >= 0; i -= 1) {
    const sentence = sentences[i]!
    if (text.slice(sentence.at[1], end).trim() !== '') return undefined
    if (sentence.field === field) return sentence
    end = sentence.at[0]
  }
  return undefined
}

/** The edits to try, the best first. */
function* edits(text: string, before: Read, field: Field, value: Value, locale: CorrectLocale): Generator<string> {
  const sentence = sentenceFor(locale, field, value)
  const own = ownSentence(text, before.sentences, field)
  if (own !== undefined && sentence !== null) yield replaced(text, own.at, sentence)
  const mentions = before.mentions[field] ?? []
  const [only] = mentions
  // a value of ours ("some") is nowhere in the words
  const said = before.reading[field] !== undefined && before.reading[field] !== 'some'
  if (value !== null && said && only !== undefined && mentions.length === 1) yield* inPlace(text, only, field, value, locale)
  if (sentence !== null) yield appended(text, sentence)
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
