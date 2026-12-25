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
    ['30 minutes, two climbs, hard', 'climbs', 0, '30 minutes, two climbs, hard. Make it without climbs.'],
    ['30 minutes, two climbs, hard', 'effort', 'easy', '30 minutes, two climbs, hard. Make it easy.'],
    ['45 minute run, intervals', 'sport', 'cycling', '45 minute run, intervals. Make it a cycling class.'],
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
    // a number for a number, where the noun still agrees; else the sentence
    ['a climb', 'climbs', 3, 'a climb. Make it 3 climbs.'],
    ['one big climb', 'climbs', 3, 'one big climb. Make it 3 climbs.'],
    ['two climbs', 'climbs', 1, 'two climbs. Make it 1 climb.'],
    ['an 80 minute ride', 'length', 45, 'an 80 minute ride. Make it 45 minutes.'],
    ['a 90 minute ride', 'length', 80, 'a 90 minute ride. Make it 80 minutes.'],
    ['a 1.5 hour ride', 'length', 45, 'a 1.5 hour ride. Make it 45 minutes.'],
    ['I am running a class for runners', 'sport', 'cycling', 'I am running a class for runners. Make it a cycling class.'],
    // quotes and brackets stay
    ['3 «climbs» today', 'climbs', 2, '2 «climbs» today'],
    ['3 «climbs» today', 'climbs', 1, '3 «climbs» today. Make it 1 climb.'],
    ['(3) climbs', 'climbs', 2, '(2) climbs'],
    ['forty (five) minutes', 'length', 60, 'forty (five) minutes. Make it 60 minutes.'],
    // the part is named in two places, so neither is written over
    ['8 sprints. The sprints are hard.', 'sprints', 7, '8 sprints. The sprints are hard. Make it 7 sprints.'],
    // what was written below our sentence is about the field: ours is moved below it
    ['hills. Make it 2 climbs. No climbs.', 'climbs', 3, 'hills. No climbs. Make it 3 climbs.'],
    ['hills.\nMake it 2 climbs.\nActually 4', 'climbs', 3, 'hills.\nActually 4. Make it 3 climbs.'],
    ['Make it 45 minutes. Actually 60 minutes.', 'length', 30, 'Actually 60 minutes. Make it 30 minutes.'],
    ['hills. Make it 45 minutes. Make it hard. No, 60 minutes.', 'length', 30, 'hills. Make it hard. No, 60 minutes. Make it 30 minutes.'],
    // something else was: ours is written anew where it stands
    ['hills. Make it 2 climbs. No sprints.', 'climbs', 3, 'hills. Make it 3 climbs. No sprints.'],
    // theirs is theirs, also when it looks like ours
    ['hills. Make it 2 big climbs. No sprints.', 'climbs', 3, 'hills. Make it 2 big climbs. No sprints. Make it 3 climbs.'],
    // without ours "no thanks" would take the sprints back, so ours stays
    ['3 sprints. Make it 2 climbs. No thanks.', 'climbs', 3, '3 sprints. Make it 2 climbs. No thanks. Make it 3 climbs.'],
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
    ['en backe', 'climbs', 2, 'en backe. Gör det till 2 klättringar.'],
    ['ett löppass, hårt', 'sport', 'cycling', 'ett löppass, hårt. Gör det till ett cykelpass.'],
    ['backar. Gör det till 2 klättringar. Inga backar.', 'climbs', 3, 'backar. Inga backar. Gör det till 3 klättringar.'],
    ['Gör det till 45 minuter. Nej, 60 minuter.', 'length', 30, 'Nej, 60 minuter. Gör det till 30 minuter.'],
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
    ['en bakke', 'climbs', 2, 'en bakke. Gør det til 2 stigninger.'],
    ['et løbehold, hårdt', 'sport', 'cycling', 'et løbehold, hårdt. Gør det til et cykelhold.'],
    ['bakker. Gør det til 2 stigninger. Ingen bakker.', 'climbs', 3, 'bakker. Ingen bakker. Gør det til 3 stigninger.'],
    ['Gør det uden stigninger. Med 3 stigninger.', 'climbs', 2, 'Med 3 stigninger. Gør det til 2 stigninger.'],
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
