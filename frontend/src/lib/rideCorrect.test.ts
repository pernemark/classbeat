import { describe, expect, it } from 'vitest'
import { correctWords, editBetween, type CorrectLocale, type Value } from './rideCorrect'
import type { Field } from './rideListed'
import { readRide } from './rideRead'

// #1662: a read value is corrected by changing the words. Each row is the words, what to change and the
// words that must come out; the reader is then asked again.

type Row = [words: string, field: Field, value: Value, out: string]

const ROWS: Record<CorrectLocale, Row[]> = {
  en: [
    ['30 minutes, two climbs, hard', 'length', 60, '60 minutes, two climbs, hard'],
    ['30 minutes, two climbs, hard', 'climbs', 3, '30 minutes, 3 climbs, hard'],
    ['30 minutes, two climbs, hard', 'climbs', 1, '30 minutes, 1 climb, hard'],
    ['30 minutes, two climbs, hard', 'climbs', 0, '30 minutes, no climbs, hard'],
    ['30 minutes, two climbs, hard', 'effort', 'easy', '30 minutes, two climbs, easy'],
    ['A 45 minute ride with 3 big climbs', 'climbs', 2, 'A 45 minute ride with 2 big climbs'],
    ['A 45 minute ride with 3 big climbs', 'length', 30, 'A 30 minute ride with 3 big climbs'],
    ['an easy hour with sprints', 'length', 45, 'an easy 45 minute class with sprints'],
    ['an easy hour with sprints', 'effort', 'hard', 'a hard hour with sprints'],
    ['an easy hour with sprints', 'sprints', 8, 'an easy hour with 8 sprints'],
    ['3 climbs and a sprint finish. Rock music.', 'finish', null, '3 climbs. Rock music.'],
    ['3 climbs and a sprint finish. Rock music.', 'music', 'pop', '3 climbs and a sprint finish. Pop music.'],
    ['30 minutes, hard, 90s house', 'music', null, '30 minutes, hard'],
    ['Two climbs and 6 sprints, no music', 'music', 'house', 'Two climbs and 6 sprints, house music'],
    ['45 minute run, intervals', 'sport', 'cycling', '45 minute ride, intervals'],
    ['45 minutes, 3 climbs', 'intervals', 4, '45 minutes, 3 climbs, 4 intervals'],
    ['something for thursday', 'length', 45, 'something for thursday, a 45 minute class'],
    ['something for thursday.', 'effort', 'hard', 'something for thursday. hard class'],
    ['', 'climbs', 3, '3 climbs'],
  ],
  sv: [
    ['30 minuter, två backar, hårt', 'length', 60, '60 minuter, två backar, hårt'],
    ['30 minuter, två backar, hårt', 'climbs', 3, '30 minuter, 3 backar, hårt'],
    ['30 minuter, två backar, hårt', 'climbs', 0, '30 minuter, inga klättringar, hårt'],
    ['30 minuter, två backar, hårt', 'effort', 'easy', '30 minuter, två backar, lätt'],
    ['Ett pass på 45 minuter med sprintar och en spurtavslutning', 'finish', null, 'Ett pass på 45 minuter med sprintar'],
    ['Ett pass på 45 minuter med sprintar', 'sprints', 8, 'Ett pass på 45 minuter med 8 sprintar'],
    ['en timme intervaller med popmusik', 'music', null, 'en timme intervaller'],
    ['en timme intervaller', 'effort', 'hard', 'en timme intervaller, hårt pass'],
    ['en timme intervaller', 'music', 'rock', 'en timme intervaller, rockmusik'],
  ],
  da: [
    ['30 minutter, to bakker, hårdt', 'length', 60, '60 minutter, to bakker, hårdt'],
    ['30 minutter, to bakker, hårdt', 'climbs', 3, '30 minutter, 3 bakker, hårdt'],
    ['30 minutter, to bakker, hårdt', 'climbs', 1, '30 minutter, 1 stigning, hårdt'],
    ['30 minutter, to bakker, hårdt', 'effort', 'moderate', '30 minutter, to bakker, moderat'],
    ['en time med bakker', 'climbs', 0, 'en time med ingen stigninger'],
    ['en time med bakker', 'effort', 'easy', 'en time med bakker, let hold'],
    ['Et hold på 45 minutter med 8 spurter', 'sprints', 0, 'Et hold på 45 minutter med ingen sprints'],
    ['en time med bakker', 'music', 'house', 'en time med bakker, house musik'],
  ],
}

describe.each(Object.keys(ROWS) as CorrectLocale[])('correcting by words, %s', (locale) => {
  it.each(ROWS[locale])('%j: %s to %s', (words, field, value, out) => {
    const next = correctWords(words, field, value, locale)
    expect(next).toBe(out)
    const read = readRide(out)
    const wanted = field === 'music' ? (value === null ? undefined : 'named') : value
    if (value === null) expect(read[field]).toBeUndefined()
    else expect(read[field]).toBe(wanted)
  })
})

/** Every value a tap can ask for, on words that already say something of each kind. */
const TAPS: [Field, Value][] = [
  ...([30, 45, 60, 90] as const).map((n): [Field, Value] => ['length', n]),
  ...(['climbs', 'sprints', 'intervals'] as const).flatMap((f) => [0, 1, 2, 7].map((n): [Field, Value] => [f, n])),
  ...(['easy', 'moderate', 'hard'] as const).map((e): [Field, Value] => ['effort', e]),
  ...(['house', 'pop', 'rock'] as const).map((g): [Field, Value] => ['music', g]),
]
const FULL: Record<CorrectLocale, string[]> = {
  en: ['', '45 minutes, 3 climbs, 5 sprints, 4 intervals, easy, disco', 'An hour and a half with hills and sprints. Hard.'],
  sv: ['', '45 minuter, 3 backar, 5 sprintar, 4 intervaller, lugnt, disco', 'En och en halv timme med backar och sprintar. Hårt.'],
  da: ['', '45 minutter, 3 bakker, 5 sprints, 4 intervaller, rolige, disco', 'Halvanden time med bakker og spurter. Hårdt.'],
}

it.each(Object.keys(FULL) as CorrectLocale[])('every tap can be written in %s, and nothing else read changes', (locale) => {
  for (const words of FULL[locale]) {
    const before = readRide(words)
    for (const [field, value] of TAPS) {
      if (before[field] === (field === 'music' ? 'named' : value)) continue
      const next = correctWords(words, field, value, locale)
      expect(next, `${words}: ${field} ${String(value)}`).not.toBeNull()
      const after = readRide(next!)
      expect({ ...after, [field]: undefined }, `${next!}`).toEqual({ ...before, [field]: undefined })
    }
  }
})

describe('the edit', () => {
  it('is the one stretch that differs', () => {
    expect(editBetween('30 min, two climbs', '30 min, 3 climbs')).toEqual({ start: 8, end: 11, insert: '3' })
    expect(editBetween('abc', 'abc, rock')).toEqual({ start: 3, end: 3, insert: ', rock' })
    expect(editBetween('a a a', 'a a')).toEqual({ start: 3, end: 5, insert: '' })
  })

  it('is refused where it would not fit in the box', () => {
    expect(correctWords('x'.repeat(1999), 'climbs', 3, 'en')).toBeNull()
  })

  it('stays quick on the longest text', () => {
    const long = 'We want 45 minutes with 3 big climbs, 8 x 30 sec sprints and rock music. '.repeat(30).slice(0, 1940)
    const from = performance.now()
    correctWords(long, 'climbs', 2, 'en')
    expect(performance.now() - from).toBeLessThan(5000)
  })
})
