import { describe, expect, it } from 'vitest'
import { SURPRISES } from '../components/start/surprise'
import { correctWords, editBetween, type CorrectLocale, type Value } from './rideCorrect'
import type { Field } from './rideListed'
import { readPlaces, readRide } from './rideRead'
import { sentenceFor } from './rideSaid'
import { CORRECTIONS, LOCALES, PLAIN } from '../test/rideSentences'

// #1662: a read value is corrected by changing the words, and the instructor's words stay theirs. Only
// the characters that were read for the field change; else a sentence is added at the end.

describe.each(LOCALES)('correcting by words, %s', (locale) => {
  it.each(CORRECTIONS[locale])('%j: %s to %s', (words, field, value, out) => {
    expect(correctWords(words, field, value, locale)).toBe(out)
    const read = readRide(out)
    if (value === null) expect(read[field]).toBeUndefined()
    else expect(read[field]).toBe(field === 'music' ? 'named' : value)
  })
})

/** Every value a tap can ask for. */
const TAPS: [Field, Value][] = [
  ...[30, 45, 60, 90].map((n): [Field, Value] => ['length', n]),
  ...(['climbs', 'sprints', 'intervals'] as const).flatMap((f) => [0, 1, 2, 7].map((n): [Field, Value] => [f, n])),
  ...['easy', 'moderate', 'hard'].map((e): [Field, Value] => ['effort', e]),
  ...['house', 'pop', 'rock'].map((g): [Field, Value] => ['music', g]),
  ['finish', null],
  ['build', null],
  ['steady', null],
  ['sport', 'cycling'],
]

/** Numbers and words that mean something else than what a chip says. */
const OTHER: Record<CorrectLocale, string[]> = {
  en: ['warm up 10 minutes', 'for my 60 year old riders', 'songs at 120 bpm', '8 x 30 sec sprints', 'on 12/24', 'at 18:30', 'room 4', '3 climbs of 5 minutes', 'I had a hard day', 'a 90 minute ride', 'an hour of hills', 'two big climbs', 'sprint finish', 'progressive', 'steady', '90s house'],
  sv: ['10 min uppvärmning', 'för mina 60 år gamla deltagare', 'låtar på 120 bpm', '8 x 30 sek sprintar', 'den 24/12', 'kl 18:30', 'sal 4', '3 backar på 5 minuter', 'jag har haft en hård dag', 'ett 90 minuters pass', 'en timme backar', 'två stora backar', 'spurtavslutning', 'stegrande', 'uthållighet', '90-tals house'],
  da: ['10 min opvarmning', 'til mine 60 år gamle ryttere', 'sange på 120 bpm', '8 x 30 sek sprints', 'den 24/12', 'kl 18.30', 'sal 4', '3 bakker a 5 minutter', 'jeg har haft en hård dag', 'et 90 minutters hold', 'en time bakker', 'to store bakker', 'spurtafslutning', 'stigende', 'udholdenhed', "90'er house"],
}
const SEPARATORS = [', ', '. ', ' and ', '\n']

/** The requests of the reader's own corpus, the Surprise table, and every pair of the pieces above. */
function texts(): [CorrectLocale, string][] {
  const out = LOCALES.flatMap((locale) => PLAIN[locale].map(([text]): [CorrectLocale, string] => [locale, text]))
  for (const entry of SURPRISES) out.push(['en', entry.text.en], ['sv', entry.text.sv], ['da', entry.text.da])
  for (const locale of Object.keys(OTHER) as CorrectLocale[]) {
    OTHER[locale].forEach((first, i) => {
      OTHER[locale].forEach((second, n) => {
        if (i !== n) out.push([locale, `${first}${SEPARATORS[(i + n) % SEPARATORS.length]!}${second}`])
      })
    })
  }
  return out
}

/** Our sentences, longest first, so that one is never cut out of another. */
const OURS = (['en', 'sv', 'da'] as const)
  .flatMap((locale) => TAPS.flatMap(([field, value]) => sentenceFor(locale, field, value) ?? []))
  .sort((a, b) => b.length - a.length)

/** The instructor's own words: without our sentences, spaces, and the full stop that sets ours apart. */
function theirs(text: string, number?: string): string {
  let out = text
  for (const sentence of OURS) out = out.replaceAll(sentence, '')
  if (number !== undefined) out = out.replace(NUMBER, number)
  return out.replace(/[\s.]/g, '')
}
/** The same with every number as "#": a tap may write a number over a number. */
const NUMBER = /\d+|\b(?:two|to)\b|två/gi
const withoutNumbers = (text: string) => theirs(text, '#')

const others = (reading: object, field: Field) => JSON.stringify(Object.entries({ ...reading, [field]: undefined }).sort())

/** Texts to tap on: as typed, and with our correction in them and more typed below it. */
function* tapped(): Generator<[CorrectLocale, string]> {
  for (const [i, [locale, text]] of texts().entries()) {
    yield [locale, text]
    const [field, value] = TAPS[i % TAPS.length]!
    const once = correctWords(text, field, value, locale)
    if (once !== null && i % 3 === 0) yield [locale, `${once} ${OTHER[locale][i % OTHER[locale].length]!}.`]
  }
}

it('keeps every word that is not ours, and reads nothing else differently', { timeout: 120_000 }, () => {
  const wrong: string[] = []
  let given = 0
  let count = 0
  for (const [locale, text] of tapped()) {
    count += 1
    const before = readPlaces(text)
    for (const [field, value] of TAPS) {
      const next = correctWords(text, field, value, locale)
      if (next === null) continue
      given += 1
      const numbers = field === 'length' || field === 'climbs' || field === 'sprints' || field === 'intervals'
      const [place] = numbers ? (before.mentions[field] ?? []) : []
      const inPlace = place && next.startsWith(text.slice(0, place[0])) && next.endsWith(text.slice(place[1]))
      const kept = inPlace || theirs(next) === theirs(text)
      if (!kept || others(readRide(next), field) !== others(before.reading, field)) {
        wrong.push(`${JSON.stringify(text)} ${field}=${String(value)} -> ${JSON.stringify(next)}`)
      }
    }
  }
  expect(wrong.slice(0, 8)).toEqual([])
  expect(count).toBeGreaterThan(1000)
  expect(given).toBeGreaterThan(count * 10)
})

/** Typed below a tap: a refusal of each part, and of what it was. */
const REFUSALS: Record<CorrectLocale, [Field, string][]> = {
  en: [['climbs', 'No climbs.'], ['sprints', 'Actually no sprints.'], ['intervals', 'Skip the intervals.'], ['length', 'Not that many minutes, not 45 minutes.'], ['effort', 'Not hard, not easy, not moderate.'], ['music', 'No music.']],
  sv: [['climbs', 'Inga backar.'], ['sprints', 'Faktiskt inga sprintar.'], ['intervals', 'Skippa intervaller.'], ['length', 'Inte 45 minuter.'], ['effort', 'Inte hårt, inte lätt, inte måttligt.'], ['music', 'Ingen musik.']],
  da: [['climbs', 'Ingen bakker.'], ['sprints', 'Faktisk ingen sprints.'], ['intervals', 'Drop intervaller.'], ['length', 'Ikke 45 minutter.'], ['effort', 'Ikke hårdt, ikke moderat.'], ['music', 'Ingen musik.']],
}

it('holds over many taps mixed with typing: words kept, a refusal never read as a wish', { timeout: 120_000 }, () => {
  // a fixed sequence, so that a failure comes back
  let seed = 7
  const pick = <T,>(list: readonly T[]): T => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return list[Math.floor((seed / 2147483648) * list.length)]!
  }
  const wrong: string[] = []
  for (let run = 0; run < 240; run += 1) {
    const locale = pick(['en', 'sv', 'da'] as const)
    let text = ''
    let typed = ''
    const steps: string[] = []
    for (let step = 0; step < 9; step += 1) {
      const kind = pick(['tap', 'tap', 'type', 'refuse'] as const)
      if (kind === 'tap') {
        const [field, value] = pick(TAPS)
        const next = correctWords(text, field, value, locale)
        steps.push(`${field}=${String(value)}`)
        if (next === null) continue
        const read = readRide(next)[field]
        if (value === null ? read !== undefined : read !== (field === 'music' ? 'named' : value)) wrong.push(`${next} | ${field} ${String(read)}`)
        text = next
      } else {
        const [field, words] = kind === 'type' ? [null, `${pick(OTHER[locale])}.`] : pick(REFUSALS[locale])
        steps.push(words)
        const add = `${text === '' ? '' : pick([' ', '\n'])}${words}`
        text += add
        typed += add
        const read = field === null ? undefined : readRide(text)[field]
        if (read !== undefined && read !== 0 && read !== 'none') wrong.push(`${text} | ${field ?? ''} ${String(read)}`)
      }
      if (withoutNumbers(text) !== withoutNumbers(typed)) {
        wrong.push(`${JSON.stringify(text)} after ${steps.join(' / ')}`)
        break
      }
    }
  }
  expect(wrong.slice(0, 6)).toEqual([])
})

describe('the sentence', () => {
  it.each(['en', 'sv', 'da'] as const)('is the last word on its field in %s, whatever stands above', (locale) => {
    for (const [field, value] of TAPS) {
      const sentence = sentenceFor(locale, field, value)
      if (sentence === null) continue
      const above = '90 minutes, 3 climbs, 8 sprints, 4 intervals, easy, steady, progressive, sprint finish'
      const read = readRide(`${above}. ${sentence}`)
      if (value === null) expect(read[field], sentence).toBeUndefined()
      else expect(read[field], sentence).toBe(field === 'music' ? 'named' : value)
    }
  })

  it('is read so only as a sentence of its own', () => {
    expect(readRide('a hard class, make it easy.').effort).toBeUndefined()
    expect(readRide('a hard class. Make it easy?').effort).toBeUndefined()
    expect(readRide('a hard class. Make it easy.').effort).toBe('easy')
  })
})

describe('the edit', () => {
  it('is the one stretch that differs', () => {
    expect(editBetween('30 min, two climbs', '30 min, 3 climbs')).toEqual({ start: 8, end: 11, insert: '3' })
    expect(editBetween('abc', 'abc, rock')).toEqual({ start: 3, end: 3, insert: ', rock' })
    expect(editBetween('a a a', 'a a')).toEqual({ start: 3, end: 5, insert: '' })
  })

  it('leaves the words alone where it would not fit in the box', () => {
    expect(correctWords('x'.repeat(1999), 'climbs', 3, 'en')).toBeNull()
    // a number that grows by a digit in a full box
    const full = `9 sprints. ${'x'.repeat(1989)}`
    expect(full).toHaveLength(2000)
    expect(readRide(full).sprints).toBe(9)
    expect(correctWords(full, 'sprints', 8, 'en')).toBe(full.replace('9', '8'))
    expect(correctWords(full, 'sprints', 10, 'en')).toBeNull()
  })

  it('stays quick on the longest text', () => {
    const long = 'We want 45 minutes with 3 big climbs, 8 x 30 sec sprints and rock music. '.repeat(30).slice(0, 1940)
    const from = performance.now()
    correctWords(long, 'climbs', 2, 'en')
    expect(performance.now() - from).toBeLessThan(5000)
  })
})
