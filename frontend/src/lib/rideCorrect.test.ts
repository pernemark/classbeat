import { describe, expect, it } from 'vitest'
import { SURPRISES } from '../components/start/surprise'
import corpus from './rideCorpus.test.ts?raw'
import { correctWords, editBetween, type CorrectLocale, type Value } from './rideCorrect'
import type { Field } from './rideListed'
import { readPlaces, readRide } from './rideRead'
import { sentenceFor } from './rideSaid'

// #1662: a read value is corrected by changing the words, and the instructor's words stay theirs. Only
// the characters that were read for the field change; else a sentence is added at the end.

type Row = [words: string, field: Field, value: Value, out: string]

/** The sentence added after `words`, after a comma or a space on a new line. */
const ROWS: Record<CorrectLocale, Row[]> = {
  en: [
    // the eleven the review of 373a373e found mangled
    ['3 climbs of 5 minutes each', 'length', 45, '3 climbs of 5 minutes each. Make it 45 minutes.'],
    ['Warm up 10 minutes, then hills', 'length', 45, 'Warm up 10 minutes, then hills. Make it 45 minutes.'],
    ['An hour of hills with a 5 min cool down', 'length', 45, 'An hour of hills with a 5 min cool down. Make it 45 minutes.'],
    ['a 90 minute ride after a 10 min warm up', 'length', 45, 'a 90 minute ride after a 10 min warm up. Make it 45 minutes.'],
    ['something for my 60 year old riders, hills', 'length', 45, 'something for my 60 year old riders, hills. Make it 45 minutes.'],
    ['120 bpm songs and two climbs', 'length', 45, '120 bpm songs and two climbs. Make it 45 minutes.'],
    ['We want 8 x 30 sec sprints', 'sprints', 7, 'We want 7 x 30 sec sprints'],
    ['Build to a big climb, then 20 seconds sprints', 'length', 30, 'Build to a big climb, then 20 seconds sprints. Make it 30 minutes.'],
    ['Hill repeats, 4 x 3 min', 'climbs', 2, 'Hill repeats, 4 x 3 min. Make it 2 climbs.'],
    ['I had a hard day, give me 2 climbs', 'effort', 'easy', 'I had a hard day, give me 2 climbs. Make it easy.'],
    ['an hour of hills', 'length', 45, 'an hour of hills. Make it 45 minutes.'],
    // only the number, with every space and capital kept
    ['  A 90 Minute RIDE\n\nwith   two big climbs  ', 'length', 45, '  A 45 Minute RIDE\n\nwith   two big climbs  '],
    ['two big climbs', 'climbs', 3, '3 big climbs'],
    ['ninety minutes', 'length', 45, '45 minutes'],
    ['30 minutes, two climbs, hard', 'climbs', 0, '30 minutes, no climbs, hard'],
    ['30 minutes, two climbs, hard', 'effort', 'easy', '30 minutes, two climbs, easy'],
    ['45 minute run, intervals', 'sport', 'cycling', '45 minute ride, intervals'],
    // a value of ours, one said in two places, a yes-or-no and music are added, never written over
    ['two big climbs', 'climbs', 0, 'two big climbs. Make it without climbs.'],
    ['an easy hour', 'effort', 'hard', 'an easy hour. Make it hard.'],
    ['sprints', 'sprints', 8, 'sprints. Make it 8 sprints.'],
    ['3 climbs and a sprint finish. Rock music.', 'finish', null, '3 climbs and a sprint finish. Rock music. Make it without a sprint finish.'],
    ['30 minutes, hard, 90s house', 'music', 'rock', '30 minutes, hard, 90s house. Make it rock music.'],
    ['something for thursday,', 'length', 45, 'something for thursday,\nMake it 45 minutes.'],
    ['something for thursday ', 'length', 45, 'something for thursday \nMake it 45 minutes.'],
    ['', 'climbs', 3, 'Make it 3 climbs.'],
    ['30 to 45 minutes', 'length', 45, '30 to 45 minutes. Make it 45 minutes.'],
    // tapped again: our sentence is written anew, not a second one
    ['hills. Make it 45 minutes.', 'length', 60, 'hills. Make it 60 minutes.'],
    ['hills. Make it 45 minutes. Make it hard.', 'length', 60, 'hills. Make it 60 minutes. Make it hard.'],
  ],
  sv: [
    ['3 backar på 5 minuter var', 'length', 45, '3 backar på 5 minuter var. Gör det till 45 minuter.'],
    ['10 minuter uppvärmning, sen 3 backar', 'length', 45, '10 minuter uppvärmning, sen 3 backar. Gör det till 45 minuter.'],
    ['ett 90 minuters pass efter 10 min uppvärmning', 'length', 45, 'ett 90 minuters pass efter 10 min uppvärmning. Gör det till 45 minuter.'],
    ['något för mina 60 år gamla deltagare, backar', 'length', 45, 'något för mina 60 år gamla deltagare, backar. Gör det till 45 minuter.'],
    ['låtar på 120 bpm och två backar', 'length', 45, 'låtar på 120 bpm och två backar. Gör det till 45 minuter.'],
    ['Vi vill ha 8 x 30 sek sprintar', 'sprints', 7, 'Vi vill ha 7 x 30 sek sprintar'],
    ['Bygg upp till en stor backe, sen 20 sekunder sprintar', 'length', 30, 'Bygg upp till en stor backe, sen 20 sekunder sprintar. Gör det till 30 minuter.'],
    ['Backintervaller, 4 x 3 min', 'climbs', 2, 'Backintervaller, 4 x 3 min. Gör det till 2 klättringar.'],
    ['Jag har haft en hård dag, ge mig 2 backar', 'effort', 'easy', 'Jag har haft en hård dag, ge mig 2 backar. Gör det lätt.'],
    ['en timme backe', 'length', 45, 'en timme backe. Gör det till 45 minuter.'],
    ['30 minuter, två backar, hårt', 'climbs', 3, '30 minuter, 3 backar, hårt'],
    ['30 till 45 minuter', 'length', 45, '30 till 45 minuter. Gör det till 45 minuter.'],
  ],
  da: [
    ['3 bakker a 5 minutter hver', 'length', 45, '3 bakker a 5 minutter hver. Gør det til 45 minutter.'],
    ['10 minutters opvarmning, så 3 bakker', 'length', 45, '10 minutters opvarmning, så 3 bakker. Gør det til 45 minutter.'],
    ['et 90 minutters hold efter 10 min opvarmning', 'length', 45, 'et 90 minutters hold efter 10 min opvarmning. Gør det til 45 minutter.'],
    ['noget til mine 60 år gamle ryttere, bakker', 'length', 45, 'noget til mine 60 år gamle ryttere, bakker. Gør det til 45 minutter.'],
    ['sange på 120 bpm og to bakker', 'length', 45, 'sange på 120 bpm og to bakker. Gør det til 45 minutter.'],
    ['Vi vil have 8 x 30 sek sprints', 'sprints', 7, 'Vi vil have 7 x 30 sek sprints'],
    ['Byg op til en stor bakke, så 20 sekunder sprints', 'length', 30, 'Byg op til en stor bakke, så 20 sekunder sprints. Gør det til 30 minutter.'],
    ['Bakkeintervaller, 4 x 3 min', 'climbs', 2, 'Bakkeintervaller, 4 x 3 min. Gør det til 2 stigninger.'],
    ['Jeg har haft en hård dag, giv mig 2 bakker', 'effort', 'easy', 'Jeg har haft en hård dag, giv mig 2 bakker. Gør det let.'],
    ['en time bakke', 'length', 45, 'en time bakke. Gør det til 45 minutter.'],
    ['30 minutter, to bakker, hårdt', 'climbs', 3, '30 minutter, 3 bakker, hårdt'],
    ['30-45 minutter', 'length', 45, '30-45 minutter. Gør det til 45 minutter.'],
  ],
}

describe.each(Object.keys(ROWS) as CorrectLocale[])('correcting by words, %s', (locale) => {
  it.each(ROWS[locale])('%j: %s to %s', (words, field, value, out) => {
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
  // the corpus has one table a language, `const EN`, `SV` and `DA`
  const out = corpus.split(/^const (?=[A-Z]{2}: Corpus)/m).slice(1).flatMap((table) => {
    const locale = table.slice(0, 2).toLowerCase() as CorrectLocale
    const rows = table.matchAll(/^ {2}\[(?:'((?:[^'\\\n]|\\.)*)'|"([^"\n]*)"), \{/gm)
    return Array.from(rows, (m): [CorrectLocale, string] => [locale, (m[1] ?? m[2]!).replace(/\\(.)/g, '$1')])
  })
  expect(out.length).toBeGreaterThan(80) // the corpus rows are in it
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

/** Whether `next` differs from `text` inside `[from, to)` alone. */
const onlyWithin = (text: string, next: string, from: number, to: number) =>
  next.length >= from + text.length - to && next.startsWith(text.slice(0, from)) && next.endsWith(text.slice(to))

it('changes nothing outside what was read for the field, and reads nothing else differently', { timeout: 60_000 }, () => {
  const all = texts()
  expect(all.length).toBeGreaterThan(800)
  const wrong: string[] = []
  let given = 0
  for (const [locale, text] of all) {
    const before = readPlaces(text)
    for (const [field, value] of TAPS) {
      const next = correctWords(text, field, value, locale)
      if (next === null) continue
      given += 1
      const spans = [
        ...(before.mentions[field] ?? []).map((m) => m.at),
        ...before.sentences.filter((s) => s.field === field).map((s) => s.at),
      ]
      const kept = next.startsWith(text) || spans.some(([from, to]) => onlyWithin(text, next, from, to))
      const after = readRide(next)
      const same = { ...after, [field]: undefined }
      if (!kept || JSON.stringify(Object.entries(same).sort()) !== JSON.stringify(Object.entries({ ...before.reading, [field]: undefined }).sort())) {
        wrong.push(`${JSON.stringify(text)} ${field}=${String(value)} -> ${JSON.stringify(next)}`)
      }
    }
  }
  expect(wrong.slice(0, 8)).toEqual([])
  expect(given).toBeGreaterThan(all.length * 10)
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
  })

  it('stays quick on the longest text', () => {
    const long = 'We want 45 minutes with 3 big climbs, 8 x 30 sec sprints and rock music. '.repeat(30).slice(0, 1940)
    const from = performance.now()
    correctWords(long, 'climbs', 2, 'en')
    expect(performance.now() - from).toBeLessThan(5000)
  })
})
