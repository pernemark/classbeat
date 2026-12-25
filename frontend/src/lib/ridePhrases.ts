// The words a correction writes into the box, in the page's language (#1662): the ones an instructor
// would write, and each one that `rideRead` reads as meant (rideCorrect.test.ts holds that). Data only.

import type { Field } from './rideListed'

export type CorrectLocale = 'en' | 'sv' | 'da'
/** Minutes, a count, an effort, a genre or a sport; null takes it out. */
export type Value = number | string | null

interface Words {
  /** The class as a phrase of its own, the length alone, and the noun form that replaces "hour". */
  length: (minutes: string) => [own: string, alone: string, noun: string]
  counts: Record<'climbs' | 'sprints' | 'intervals', [none: string, one: string, many: string]>
  /** The word alone, and the phrase of its own. */
  effort: Record<string, [word: string, own: string]>
  sport: Record<string, string>
  music: Record<string, string>
}

const WORDS: Record<CorrectLocale, Words> = {
  en: {
    length: (n) => [`a ${n} minute class`, `${n} minutes`, `${n} minute class`],
    counts: {
      climbs: ['no climbs', '1 climb', 'climbs'],
      sprints: ['no sprints', '1 sprint', 'sprints'],
      intervals: ['no intervals', '1 interval', 'intervals'],
    },
    effort: { easy: ['easy', 'easy class'], moderate: ['moderate', 'moderate class'], hard: ['hard', 'hard class'] },
    sport: { cycling: 'ride', running: 'run' },
    music: { house: 'house music', pop: 'pop music', rock: 'rock music' },
  },
  sv: {
    length: (n) => [`ett pass på ${n} minuter`, `${n} minuter`, `${n} minuters pass`],
    counts: {
      climbs: ['inga klättringar', '1 klättring', 'klättringar'],
      sprints: ['inga sprintar', '1 sprint', 'sprintar'],
      intervals: ['inga intervaller', '1 intervall', 'intervaller'],
    },
    effort: { easy: ['lätt', 'lätt pass'], moderate: ['måttligt', 'måttligt pass'], hard: ['hårt', 'hårt pass'] },
    sport: { cycling: 'cykelpass', running: 'löppass' },
    music: { house: 'house musik', pop: 'popmusik', rock: 'rockmusik' },
  },
  da: {
    length: (n) => [`et hold på ${n} minutter`, `${n} minutter`, `${n} minutters hold`],
    counts: {
      climbs: ['ingen stigninger', '1 stigning', 'stigninger'],
      sprints: ['ingen sprints', '1 sprint', 'sprints'],
      intervals: ['ingen intervaller', '1 interval', 'intervaller'],
    },
    effort: { easy: ['let', 'let hold'], moderate: ['moderat', 'moderat hold'], hard: ['hårdt', 'hårdt hold'] },
    sport: { cycling: 'cykelhold', running: 'løbehold' },
    music: { house: 'house musik', pop: 'popmusik', rock: 'rockmusik' },
  },
}

export interface Phrases {
  /** To stand where the old words stood, the likeliest first. */
  inPlace: string[]
  /** To stand by itself at the end. */
  own: string
}

export function phrasesFor(locale: CorrectLocale, field: Field, value: number | string): Phrases {
  const words = WORDS[locale]
  const one = (text: string): Phrases => ({ inPlace: [text], own: text })
  switch (field) {
    case 'length': {
      const [own, alone] = words.length(String(value))
      return { inPlace: [alone, own], own }
    }
    case 'climbs':
    case 'sprints':
    case 'intervals': {
      const [none, single, many] = words.counts[field]
      return one(value === 0 ? none : value === 1 ? single : `${String(value)} ${many}`)
    }
    case 'effort': {
      const [word, own] = words.effort[String(value)]!
      return { inPlace: [word], own }
    }
    case 'sport':
      return one(words.sport[String(value)]!)
    default:
      return one(words.music[String(value)]!)
  }
}

/** "a 60 minute class" where only the word for the hour is replaced. */
export const lengthNoun = (locale: CorrectLocale, minutes: number) => WORDS[locale].length(String(minutes))[2]
