// The plain sentences a correction appends (#1662), in en, sv and da: "Make it 45 minutes." One of them,
// standing as a sentence of its own, voids what the text above it says of its field (`rideOrder`). The reader
// knows exactly these, so that it can also find the one it wrote before. Pure.

import type { Field } from './rideListed'
import { BREAK, tokens } from './rideTokens'

export type CorrectLocale = 'en' | 'sv' | 'da'
/** Minutes, a count, an effort, a genre or a sport; null takes it out. */
export type Value = number | string | null

/** The longest and shortest class, and the most parts, a sentence is written for. */
const LENGTHS = { from: 10, to: 180 }
const MOST = 20

interface Words {
  length: (n: number) => string
  counts: Record<'climbs' | 'sprints' | 'intervals', [none: string, one: string, many: string]>
  effort: Record<'easy' | 'moderate' | 'hard', string>
  without: Record<'finish' | 'build' | 'steady', string>
  music: Record<'house' | 'pop' | 'rock', string>
  cycling: string
}

const WORDS: Record<CorrectLocale, Words> = {
  en: {
    length: (n) => `Make it ${String(n)} minutes.`,
    counts: {
      climbs: ['Make it without climbs.', 'Make it 1 climb.', 'climbs'],
      sprints: ['Make it without sprints.', 'Make it 1 sprint.', 'sprints'],
      intervals: ['Make it without intervals.', 'Make it 1 interval.', 'intervals'],
    },
    effort: { easy: 'Make it easy.', moderate: 'Make it moderate.', hard: 'Make it hard.' },
    without: {
      finish: 'Make it without a sprint finish.',
      build: 'Make it without a build-up.',
      steady: 'Make it without a steady pace.',
    },
    music: { house: 'Make it house music.', pop: 'Make it pop music.', rock: 'Make it rock music.' },
    cycling: 'Make it a cycling class.',
  },
  sv: {
    length: (n) => `Gör det till ${String(n)} minuter.`,
    counts: {
      climbs: ['Gör det utan klättringar.', 'Gör det till 1 klättring.', 'klättringar'],
      sprints: ['Gör det utan sprintar.', 'Gör det till 1 sprint.', 'sprintar'],
      intervals: ['Gör det utan intervaller.', 'Gör det till 1 intervall.', 'intervaller'],
    },
    effort: { easy: 'Gör det lätt.', moderate: 'Gör det måttligt.', hard: 'Gör det hårt.' },
    without: {
      finish: 'Gör det utan spurtavslutning.',
      build: 'Gör det utan stegring.',
      steady: 'Gör det utan jämnt tempo.',
    },
    music: { house: 'Gör det till house.', pop: 'Gör det till popmusik.', rock: 'Gör det till rockmusik.' },
    cycling: 'Gör det till ett cykelpass.',
  },
  da: {
    length: (n) => `Gør det til ${String(n)} minutter.`,
    counts: {
      climbs: ['Gør det uden stigninger.', 'Gør det til 1 stigning.', 'stigninger'],
      sprints: ['Gør det uden sprints.', 'Gør det til 1 sprint.', 'sprints'],
      intervals: ['Gør det uden intervaller.', 'Gør det til 1 interval.', 'intervaller'],
    },
    effort: { easy: 'Gør det let.', moderate: 'Gør det moderat.', hard: 'Gør det hårdt.' },
    without: {
      finish: 'Gør det uden spurtafslutning.',
      build: 'Gør det uden stigende tempo.',
      steady: 'Gør det uden jævnt tempo.',
    },
    music: { house: 'Gør det til house.', pop: 'Gør det til popmusik.', rock: 'Gør det til rockmusik.' },
    cycling: 'Gør det til et cykelhold.',
  },
}

const MANY: Record<CorrectLocale, (n: number, noun: string) => string> = {
  en: (n, noun) => `Make it ${String(n)} ${noun}.`,
  sv: (n, noun) => `Gör det till ${String(n)} ${noun}.`,
  da: (n, noun) => `Gør det til ${String(n)} ${noun}.`,
}

/** The sentence that says `value` for a field, or null when there is none. */
export function sentenceFor(locale: CorrectLocale, field: Field, value: Value): string | null {
  const words = WORDS[locale]
  switch (field) {
    case 'length':
      return typeof value === 'number' && value >= LENGTHS.from && value <= LENGTHS.to ? words.length(value) : null
    case 'climbs':
    case 'sprints':
    case 'intervals': {
      const n = value === null ? 0 : Number(value)
      const [none, one, noun] = words.counts[field]
      if (!Number.isInteger(n) || n < 0 || n > MOST) return null
      return n === 0 ? none : n === 1 ? one : MANY[locale](n, noun)
    }
    case 'effort':
      return value === 'easy' || value === 'moderate' || value === 'hard' ? words.effort[value] : null
    case 'finish':
    case 'build':
    case 'steady':
      return value === null ? words.without[field] : null
    case 'music':
      return value === 'house' || value === 'pop' || value === 'rock' ? words.music[value] : null
    case 'sport':
      return value === 'cycling' ? words.cycling : null
    default:
      return null
  }
}

export interface Said {
  field: Field
  value: Value
}

const keyOf = (list: string[]) => list.filter((token) => token !== BREAK).join(' ')

let known: Map<string, Said> | null = null

/** Every sentence there is, by its words; made once, when first asked for. */
function all(): Map<string, Said> {
  const out = new Map<string, Said>()
  const values: [Field, Value[]][] = [
    ['length', Array.from({ length: LENGTHS.to - LENGTHS.from + 1 }, (_, i) => LENGTHS.from + i)],
    ...(['climbs', 'sprints', 'intervals'] as const).map((f): [Field, Value[]] => [f, Array.from({ length: MOST + 1 }, (_, i) => i)]),
    ['effort', ['easy', 'moderate', 'hard']],
    ['finish', [null]],
    ['build', [null]],
    ['steady', [null]],
    ['music', ['house', 'pop', 'rock']],
    ['sport', ['cycling']],
  ]
  for (const locale of Object.keys(WORDS) as CorrectLocale[]) {
    for (const [field, list] of values) {
      for (const value of list) out.set(keyOf(tokens(sentenceFor(locale, field, value)!)), { field, value })
    }
  }
  return out
}

/** What a clause says, when it is one of the sentences and nothing else. */
export function saidBy(clause: string[]): Said | null {
  // every one of them starts so; the table is not made for words that have none
  if (clause[0] !== 'make' && clause[0] !== 'gör' && clause[0] !== 'gør') return null
  known ??= all()
  return known.get(keyOf(clause)) ?? null
}
