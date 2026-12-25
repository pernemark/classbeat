// Correcting what was read by changing the words (#1662): the request stays the only truth, so a
// correction is an edit of the text, never a setting beside it. Pure. Every edit is tried on the reader
// itself: it is given only when the reader then reads the wanted value and everything else as before.

import { lengthNoun, phrasesFor, type CorrectLocale, type Value } from './ridePhrases'
import { kindOf } from './rideKnown'
import type { Field } from './rideListed'
import { readRide, type RideReading } from './rideRead'
import { unaccented } from './rideText'
import { MAX_CHARS } from './rideTokens'
import * as w from './rideWords'
import { sportHint } from './sportHint'

export type { CorrectLocale, Value }

interface Word {
  start: number
  end: number
  low: string
}

/** The words and numbers of a text with their places. */
function wordsOf(text: string): Word[] {
  return Array.from(text.matchAll(/\d+(?:[.,]\d+)?|\p{L}+(?:'\p{L}+)*/gu), (m) => ({
    start: m.index,
    end: m.index + m[0].length,
    low: unaccented(m[0].toLowerCase()),
  }))
}

const isNumber = (low: string) => /^\d/.test(low) || w.NUMBER_WORDS.has(low)
const isEffort = (low: string) => Object.values(w.EFFORT_WORDS).some((list) => list.has(low))
const isLengthUnit = (low: string) => w.MINUTE_UNITS.has(low) || w.HOUR_UNITS.has(low) || w.HALF.has(low) || w.QUARTER.has(low)

/** Whether a word can be part of what was read for a field. */
const ANCHORS: Record<Field, (low: string) => boolean> = {
  length: (low) => isNumber(low) || isLengthUnit(low) || /^(halv|trekvart)/.test(low),
  climbs: (low) => kindOf(low) === 'climbs',
  sprints: (low) => kindOf(low) === 'sprints',
  intervals: (low) => kindOf(low) === 'intervals',
  finish: (low) => w.FINISH_WORDS.has(low) || kindOf(low) === 'sprints' || w.END_WORDS.has(low),
  build: (low) => w.BUILD_WORDS.has(low) || w.HARDER.has(low) || low === 'build' || low === 'building',
  effort: isEffort,
  steady: (low) => w.STEADY_WORDS.has(low) || ['zone', 'zon', 'jämnt', 'jämn', 'jævnt', 'jævn'].includes(low),
  sport: (low) => sportHint(low) === 'running',
  music: (low) => w.MUSIC_WORDS.has(low),
}

/** A correction is tried on at most this many places, so that it stays quick on a long text. */
const MAX_PLACES = 8

const isWanted = (read: RideReading, field: Field, value: Value): boolean => {
  if (field === 'music') return read.music === (value === null ? undefined : 'named')
  if (field === 'sport') return read.sport === (value === 'running' ? 'running' : 'cycling')
  if (value === null) return read[field] === undefined || read[field] === 0
  return read[field] === value
}

/** Every other thing read is as it was. */
function restKept(before: RideReading, after: RideReading, field: Field): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof RideReading)[])
  keys.delete(field)
  return [...keys].every((key) => before[key] === after[key])
}

/** Words that lead on to what follows: none may be left behind when it is taken out. */
const LEADS = new Set(['and', 'with', 'of', 'och', 'med', 'og', 'plus', 'each', 'varje', 'hver', ...w.NEGATORS])

/**
 * Whether the words before `at` belong with what is replaced there: a number, an article or an
 * adjective in front of new words ("two 3 climbs"), a genre in front of another, or a leading word
 * in front of nothing ("climbs and.").
 */
function dangling(field: Field, value: Value, before: Word | undefined, text: string, at: number): boolean {
  if (before === undefined || !/^[ \t-]*$/.test(text.slice(before.end, at))) return false
  const { low } = before
  if (value === null && LEADS.has(low)) return true
  // "90s house" goes whole
  if (field === 'music') return w.MUSIC_WORDS.has(low) || isNumber(low) || (low === 's' && /\d$/.test(text.slice(0, before.start)))
  // "an easy hour" takes "a hard hour": the article stays
  if (field === 'effort') return false
  return isNumber(low) || w.ARTICLES.has(low) || w.ADJECTIVES.has(low)
}

/** English "a" and "an" before the new word. */
const article = (head: string, next: string) =>
  head.replace(/\b([Aa])n? $/, (_, a: string) => `${a}${/^[aeiou]/i.test(next) ? 'n' : ''} `)

const cased = (like: string, phrase: string) =>
  /^\p{Lu}/u.test(like) ? phrase.charAt(0).toUpperCase() + phrase.slice(1) : phrase

/** The text without `[from, to)`, with the comma and spaces that would be left over. */
function removed(text: string, from: number, to: number): string {
  const head = text.slice(0, from).replace(/[ \t]+$/, '')
  const tail = text.slice(to).replace(/^[ \t]+/, '')
  if (head === '' || /[.!?\n]$/.test(head)) return head + (head === '' ? '' : ' ') + tail.replace(/^[,;:.!]\s*/, '')
  if (/[,;:]$/.test(head) && /^([,;:.!?]|$)/.test(tail)) return head.slice(0, -1) + tail
  return tail === '' || /^[,;:.!?]/.test(tail) ? head + tail : `${head} ${tail}`
}

/** The words added as a part of their own, after what is there. */
function appended(text: string, phrase: string): string {
  const base = text.replace(/\s+$/, '')
  if (base === '') return phrase
  return `${base}${/[.!?:]$/.test(base) ? ' ' : /[,;]$/.test(base) ? ' ' : ', '}${phrase}`
}

/** The places of the field's words, last first: the reader mostly goes by the last. */
function places(words: Word[], field: Field): number[] {
  return words.flatMap((word, i) => (ANCHORS[field](word.low) ? [i] : [])).reverse().slice(0, MAX_PLACES)
}

const replaced = (text: string, { start, end }: { start: number; end: number }, insert: string) =>
  `${text.slice(0, start)}${insert}${text.slice(end)}`

/** Edits of one word, which keep the sentence around it: the number, or the hour. */
function* oneWord(text: string, field: Field, value: Value, locale: CorrectLocale): Generator<string> {
  if (typeof value !== 'number' || value < 2) return
  const words = wordsOf(text)
  const count = field === 'climbs' || field === 'sprints' || field === 'intervals'
  for (const at of places(words, field)) {
    const word = words[at]!
    // "45 min" keeps its unit, "two big climbs" its adjective and its plural
    if (field === 'length') {
      if (/^\d/.test(word.low)) yield replaced(text, word, String(value))
      else if (w.HOUR_UNITS.has(word.low) && at > 0 && !w.ARTICLES.has(words[at - 1]!.low) && !isNumber(words[at - 1]!.low)) {
        yield article(text.slice(0, word.start), String(value)) + lengthNoun(locale, value) + text.slice(word.end)
      }
    } else if (count) {
      for (let n = at - 1; n >= Math.max(at - 3, 0); n -= 1) {
        const number = words[n]!
        if (isNumber(number.low) && number.low !== '1' && number.low !== 'one') yield replaced(text, number, String(value))
      }
    }
  }
}

/** A stretch around a word of the field, the smallest first, replaced or taken out. */
function* stretches(text: string, field: Field, value: Value, locale: CorrectLocale): Generator<string> {
  const words = wordsOf(text)
  const inPlace = value === null ? [null] : phrasesFor(locale, field, value).inPlace
  for (const at of places(words, field)) {
    const windows: [number, number][] = []
    for (let from = Math.max(at - 3, 0); from <= at; from += 1) {
      for (let to = at; to <= Math.min(at + 3, words.length - 1); to += 1) windows.push([from, to])
    }
    windows.sort((a, b) => a[1] - a[0] - (b[1] - b[0]) || b[0] - a[0])
    for (const phrase of inPlace) {
      for (const [from, to] of windows) {
        const [start, end] = [words[from]!.start, words[to]!.end]
        const span = text.slice(start, end)
        // never across a sentence or a comma
        if (/[.,;!?\n]/.test(span.replace(/(\d)[.,](\d)/g, '$1$2'))) continue
        if (dangling(field, value, words[from - 1], text, start)) continue
        if (phrase === null) {
          // "harder than the last" goes whole
          if (![words[to + 1]?.low, words[to]!.low].some((low) => ['than', 'än', 'end', 'the'].includes(low ?? ''))) {
            yield removed(text, start, end)
          }
        } else {
          const head = locale === 'en' ? article(text.slice(0, start), phrase) : text.slice(0, start)
          yield `${head}${cased(span, phrase)}${text.slice(end)}`
        }
      }
    }
  }
}

/** Every mention taken out, then the new words added: for a value said twice in two ways. */
function* rewritten(text: string, field: Field, value: Value, locale: CorrectLocale): Generator<string> {
  let left = text
  for (let round = 0; round < MAX_PLACES; round += 1) {
    const words = wordsOf(left)
    const [at] = places(words, field)
    if (at === undefined) break
    let from = at
    while (from > 0 && dangling(field, null, words[from - 1], left, words[from]!.start)) from -= 1
    // "hills and sprints" without the hills is "sprints"
    const to = w.AND.has(words[at + 1]?.low ?? '') ? at + 1 : at
    left = removed(left, words[from]!.start, words[to]!.end)
    yield value === null ? left : appended(left, phrasesFor(locale, field, value).own)
  }
}

/** The text with the field read as `value` (null: not read at all, or none), or null when no edit does it. */
export function correctWords(text: string, field: Field, value: Value, locale: CorrectLocale): string | null {
  const before = readRide(text)
  const good = (next: string) => {
    if (next === text || next.length > MAX_CHARS) return false
    const after = readRide(next)
    return isWanted(after, field, value) && restKept(before, after, field)
  }
  for (const next of oneWord(text, field, value, locale)) if (good(next)) return next
  for (const next of stretches(text, field, value, locale)) if (good(next)) return next
  if (value !== null) {
    const next = appended(text, phrasesFor(locale, field, value).own)
    if (good(next)) return next
  }
  for (const next of rewritten(text, field, value, locale)) if (good(next)) return next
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
