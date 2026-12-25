import { describe, expect, it } from 'vitest'
import type { Field } from './rideListed'
import { readRide } from './rideRead'

// #1662: the text is read in the order it is written. Every kind of statement about a field stands before
// and after every other, in three languages, against what a person would understand: what is said last. The
// reader may leave that unread; it may never read anything else. After our own correction it reads it.

/** What a person takes a statement to say, "refused" for a refusal; `null` when it gives no one value. */
type Meant = number | string | true | null
type Kind = 'asked' | 'refused' | 'range' | 'correction' | 'edited' | 'another' | 'unnamed' | 'taken back'
type Statements = Partial<Record<Kind, [text: string, meant: Meant]>>

const TABLE: Record<'en' | 'sv' | 'da', Partial<Record<Field, Statements>>> = {
  en: {
    length: {
      asked: ['A 90 minute ride', 90],
      refused: ['Not 90 minutes', 'refused'],
      range: ['Thirty to forty-five minutes', null],
      correction: ['Make it 45 minutes', 45],
      edited: ['Make it a 50 minute class please', 50],
      another: ['Actually 60 minutes', 60],
      unnamed: ['Actually, 75', 75],
    },
    climbs: {
      asked: ['We want 4 climbs', 4],
      refused: ['No climbs', 'refused'],
      range: ['3 to 5 climbs', null],
      correction: ['Make it 2 climbs', 2],
      edited: ['Make it 3 big climbs', 3],
      another: ['Actually no climbs', 'refused'],
      unnamed: ['Make it 6', 6],
    },
    sprints: {
      asked: ['8 sprints', 8],
      refused: ['Without sprints', 'refused'],
      range: ['Twenty to thirty sprints', null],
      correction: ['Make it 7 sprints', 7],
      edited: ['Make it only 5 sprints', 5],
      another: ['On second thought no sprints', 'refused'],
      unnamed: ['4 instead', 4],
    },
    intervals: {
      asked: ['6 intervals', 6],
      refused: ['No intervals', 'refused'],
      range: ['4-6 intervals', null],
      correction: ['Make it 5 intervals', 5],
      edited: ['Make it 3 long intervals', 3],
      another: ['Skip the intervals', 'refused'],
      unnamed: ['Or 2', 2],
    },
    effort: {
      asked: ['An easy class', 'easy'],
      refused: ['Not easy', 'refused'],
      correction: ['Make it hard', 'hard'],
      edited: ['Make it moderate please', 'moderate'],
      another: ['Actually easy', 'easy'],
      unnamed: ['Make it a bit harder', 'hard'],
    },
    music: {
      asked: ['Pop music', 'named'],
      refused: ['No music', 'refused'],
      correction: ['Make it rock music', 'named'],
      edited: ['Make it house music please', 'named'],
      another: ['Actually no music', 'refused'],
    },
    finish: {
      asked: ['A sprint finish', true],
      refused: ['No sprint finish', 'refused'],
      correction: ['Make it without a sprint finish', 'refused'],
      edited: ['Make it without the sprint finish please', 'refused'],
    },
    build: {
      asked: ['A progressive ride', true],
      refused: ['Not progressive', 'refused'],
      correction: ['Make it without a build-up', 'refused'],
      edited: ['Make it without any build up', 'refused'],
    },
    steady: {
      asked: ['A steady ride', true],
      refused: ['Not steady', 'refused'],
      correction: ['Make it without a steady pace', 'refused'],
      edited: ['Make it without any steady riding', 'refused'],
    },
    sport: {
      asked: ['A run', 'running'],
      refused: ['Not a run', 'refused'],
      correction: ['Make it a cycling class', 'cycling'],
      edited: ['Make it a cycling class please', 'cycling'],
    },
  },
  sv: {
    length: {
      asked: ['Ett pass på 90 minuter', 90],
      refused: ['Inte 90 minuter', 'refused'],
      range: ['Trettio till fyrtiofem minuter', null],
      correction: ['Gör det till 45 minuter', 45],
      edited: ['Gör det till ett pass på 50 minuter tack', 50],
      another: ['Nej, 60 minuter', 60],
      unnamed: ['Gör det till 75', 75],
    },
    climbs: {
      asked: ['Vi vill ha 4 backar', 4],
      refused: ['Inga backar', 'refused'],
      range: ['Tre till fem backar', null],
      correction: ['Gör det till 2 klättringar', 2],
      edited: ['Gör det till 3 stora backar', 3],
      another: ['Faktiskt inga backar', 'refused'],
      unnamed: ['Nej, 6 istället', 6],
    },
    sprints: {
      asked: ['8 spurter', 8],
      refused: ['Utan spurter', 'refused'],
      range: ['4-6 sprintar', null],
      correction: ['Gör det till 7 sprintar', 7],
      edited: ['Gör det till bara 5 sprintar', 5],
      another: ['Skippa sprintarna, inga sprintar', 'refused'],
      unnamed: ['Eller 4', 4],
    },
    intervals: {
      asked: ['6 intervaller', 6],
      refused: ['Inga intervaller', 'refused'],
      range: ['fyra fem intervaller', null],
      correction: ['Gör det till 5 intervaller', 5],
      edited: ['Gör det till 3 långa intervaller', 3],
      another: ['Strunta i intervaller', 'refused'],
      unnamed: ['Gör det till 2', 2],
    },
    effort: {
      asked: ['Ett lätt pass', 'easy'],
      refused: ['Inte lätt', 'refused'],
      correction: ['Gör det hårt', 'hard'],
      edited: ['Gör det måttligt tack', 'moderate'],
      another: ['Faktiskt lätt', 'easy'],
      unnamed: ['Lite hårdare', 'hard'],
    },
    music: {
      asked: ['Popmusik', 'named'],
      refused: ['Ingen musik', 'refused'],
      correction: ['Gör det till rockmusik', 'named'],
      edited: ['Gör det till house tack', 'named'],
      another: ['Faktiskt ingen musik', 'refused'],
    },
    finish: {
      asked: ['En slutspurt', true],
      refused: ['Ingen slutspurt', 'refused'],
      correction: ['Gör det utan spurtavslutning', 'refused'],
      edited: ['Gör det utan spurt på slutet', 'refused'],
    },
    build: {
      asked: ['Ett stegrande pass', true],
      refused: ['Inte stegrande', 'refused'],
      correction: ['Gör det utan stegring', 'refused'],
      edited: ['Gör det utan någon stegring', 'refused'],
    },
    steady: {
      asked: ['Jämnt tempo', true],
      refused: ['Inte jämnt tempo', 'refused'],
      correction: ['Gör det utan jämnt tempo', 'refused'],
      edited: ['Gör det utan jämn fart', 'refused'],
    },
    sport: {
      asked: ['Ett löppass', 'running'],
      refused: ['Ingen löpning', 'refused'],
      correction: ['Gör det till ett cykelpass', 'cycling'],
      edited: ['Gör det till ett cykelpass tack', 'cycling'],
    },
  },
  da: {
    length: {
      asked: ['Et hold på 90 minutter', 90],
      refused: ['Ikke 90 minutter', 'refused'],
      range: ['Tredive til femogfyrre minutter', null],
      correction: ['Gør det til 45 minutter', 45],
      edited: ['Gør det til et hold på 50 minutter tak', 50],
      another: ['Nej, 60 minutter', 60],
      unnamed: ['Gør det til 75', 75],
    },
    climbs: {
      asked: ['Vi vil have 4 bakker', 4],
      refused: ['Ingen bakker', 'refused'],
      range: ['To til tre bakker', null],
      correction: ['Gør det til 2 stigninger', 2],
      edited: ['Gør det uden store stigninger', 'refused'],
      another: ['Faktisk ingen bakker', 'refused'],
      unnamed: ['Nej, to', 2],
    },
    sprints: {
      asked: ['8 spurter', 8],
      refused: ['Uden spurter', 'refused'],
      range: ['To-tre spurter', null],
      correction: ['Gør det til 7 sprints', 7],
      edited: ['Gør det til kun 5 sprints', 5],
      another: ['Alligevel ingen sprints', 'refused'],
      unnamed: ['Eller 4', 4],
    },
    intervals: {
      asked: ['6 intervaller', 6],
      refused: ['Ingen intervaller', 'refused'],
      range: ['4-6 intervaller', null],
      correction: ['Gør det til 5 intervaller', 5],
      edited: ['Gør det til 3 lange intervaller', 3],
      another: ['Drop intervaller', 'refused'],
      unnamed: ['Gør det til to', 2],
    },
    effort: {
      asked: ['Et hårdt hold', 'hard'],
      refused: ['Ikke hårdt', 'refused'],
      correction: ['Gør det let', 'easy'],
      edited: ['Gør det moderat tak', 'moderate'],
      another: ['Faktisk hårdt', 'hard'],
      unnamed: ['Lidt hårdere', 'hard'],
    },
    music: {
      asked: ['Popmusik', 'named'],
      refused: ['Ingen musik', 'refused'],
      correction: ['Gør det til rockmusik', 'named'],
      edited: ['Gør det til house tak', 'named'],
      another: ['Faktisk ingen musik', 'refused'],
    },
    finish: {
      asked: ['En slutspurt', true],
      refused: ['Ingen slutspurt', 'refused'],
      correction: ['Gør det uden spurtafslutning', 'refused'],
      edited: ['Gør det uden spurt til sidst', 'refused'],
    },
    build: {
      asked: ['Et progressivt hold', true],
      refused: ['Ikke progressivt', 'refused'],
      correction: ['Gør det uden stigende tempo', 'refused'],
      edited: ['Gør det uden noget stigende tempo', 'refused'],
    },
    steady: {
      asked: ['Jævnt tempo', true],
      refused: ['Ikke jævnt tempo', 'refused'],
      correction: ['Gør det uden jævnt tempo', 'refused'],
      edited: ['Gør det uden jævn fart', 'refused'],
    },
    sport: {
      asked: ['Et løbehold', 'running'],
      refused: ['Ikke løb', 'refused'],
      correction: ['Gør det til et cykelhold', 'cycling'],
      edited: ['Gør det til et cykelhold tak', 'cycling'],
    },
  },
}
const TAKEN_BACK = { en: ['No thanks', 'Actually, no', 'Never mind'], sv: ['Nej tack', 'Faktiskt inte'], da: ['Nej tak', 'Alligevel ikke'] }

const COUNTED = new Set<Field>(['climbs', 'sprints', 'intervals'])

/** Whether what was read is what a person understands, or nothing. "Some" says no number, of a part that is wanted. */
function isRight(field: Field, read: unknown, meant: Meant): boolean {
  if (read === undefined || (field === 'sport' && read === 'cycling')) return true
  if (meant === 'refused') return read === (field === 'music' ? 'none' : 0)
  return read === meant || (COUNTED.has(field) && read === 'some')
}

describe.each(['en', 'sv', 'da'] as const)('two statements about one field, %s', (locale) => {
  const fields = Object.entries(TABLE[locale]) as [Field, Statements][]
  it.each(fields)('%s: every kind after every other', (field, statements) => {
    const wrong: string[] = []
    const all = Object.entries(statements) as [Kind, [string, Meant]][]
    for (const [, [one]] of all) {
      for (const [second, [two, meant]] of all) {
        for (const end of ['. ', '.\n']) {
          const text = `${one}${end}${two}.`
          const read = readRide(text)[field]
          const ours = second === 'correction'
          const exact = meant === 'refused' ? read === undefined || read === 0 || read === 'none' : read === meant
          if (!isRight(field, read, meant) || (ours && !exact)) wrong.push(`${text} -> ${String(read)}`)
        }
      }
      for (const no of TAKEN_BACK[locale]) {
        const text = `${one}. ${no}.`
        const read = readRide(text)[field]
        if (field !== 'sport' && read !== undefined && read !== 0) wrong.push(`${text} -> ${String(read)}`)
      }
    }
    expect(wrong).toEqual([])
  })
})

describe('what stands below our correction', () => {
  it.each([
    // the review of e0397fbf
    ['Make it 3 climbs. Actually no climbs.', 'climbs', undefined],
    ['hills. Make it 2 climbs. No climbs.', 'climbs', undefined],
    ['Make it 3 sprints. No sprints.', 'sprints', undefined],
    ['Make it rock music. Actually no music.', 'music', undefined],
    ['Make it 45 minutes. Actually 60 minutes.', 'length', undefined],
    ['Make it 45 minutes. Then 30 minutes instead.', 'length', undefined],
    ['Gör det till 45 minuter. Nej, 60 minuter.', 'length', undefined],
    ['Gør det uden stigninger. Med 3 stigninger.', 'climbs', undefined],
    ['3 climbs. Make it 3 climbs. No thanks.', 'climbs', undefined],
    // the other fields and what says nothing of the field do not touch it
    ['Make it 3 climbs. No sprints. Rock music.', 'climbs', 3],
    ['Make it 45 minutes. Warm up 10 minutes, then 3 climbs of 5 minutes.', 'length', 45],
    ['90 minutes, 2 climbs. Make it 45 minutes. No thanks.', 'climbs', 2],
    ['8 sprints. Make it without a sprint finish.', 'sprints', 8],
    ['Gör det till 45 minuter. Inga backar.', 'length', 45],
    ['Gør det til 45 minutter. Ingen bakker.', 'length', 45],
    // a list's own numbers name nothing
    ['1. Warm up\n2. 3 climbs\n3. Rock music', 'climbs', 3],
  ] as [string, Field, unknown][])('%j: %s', (text, field, value) => {
    expect(readRide(text)[field]).toBe(value)
  })
})

describe('a clause that names nothing speaks of what stands before it', () => {
  it.each([
    'Make it 3 climbs. Scratch that.', 'Make it 3 climbs. Or maybe not.', 'Make it 3 climbs. I changed my mind.', 'Make it 3 climbs. Remove those.',
    'Make it 3 climbs. Only two of them.', 'Make it 3 climbs. One more.', 'Make it 3 climbs. Actually, 5.', 'Make it 3 climbs. Zero climbs.',
    'Gör det till 3 klättringar. Ta bort klättringarna.', 'Gör det till 3 klättringar. Jag ångrar mig.', 'Gör det till 3 klättringar. Bara en.',
    'Gør det til 3 stigninger. Fjern dem.', 'Gør det til 3 stigninger. Måske ikke.', 'Gør det til 3 stigninger. Kun to.',
  ])('%j leaves the climbs unread', (text) => {
    expect(readRide(text).climbs).toBeUndefined()
  })

  it.each(['Make it 45 minutes. 60.', 'Make it 45 minutes. A bit shorter.', 'Gör det till 45 minuter. Lite kortare.', 'Gør det til 45 minutter. Lidt længere.'])('%j leaves the length unread', (text) => {
    expect(readRide(text).length).toBeUndefined()
  })

  it.each(['3 climbs. All out.', '3 climbs, or so', '3 climbs, one of them long', '3 climbs. I want to', '3 climbs, no longer'])('%j does not', (text) => {
    expect(readRide(text).climbs).toBe(3)
  })

  it('takes a stretch of the class for no other length', () => {
    expect(readRide('a 60 minute ride. We start with 10 minutes easy.').length).toBe(60)
    expect(readRide('Make it 45 minutes. Start with 60 minutes.').length).toBeUndefined()
  })
})

describe('a range is no number', () => {
  it.each([
    ['thirty to forty-five minutes', 'length', undefined],
    ['thirty to fifty minutes', 'length', undefined],
    ['a ride of 30 min to 45 min', 'length', undefined],
    ['trettio till fyrtiofem minuter', 'length', undefined],
    ['tredive til femogfyrre minutter', 'length', undefined],
    ['twenty to thirty sprints', 'sprints', 'some'],
    ['two to three climbs', 'climbs', 'some'],
    ['två-tre backar', 'climbs', 'some'],
    ['tre fyra backar', 'climbs', 'some'],
    ['to til tre bakker', 'climbs', 'some'],
    ['to-tre bakker', 'climbs', 'some'],
    // and one number in two words is one
    ['a forty five minute ride', 'length', 45],
    ['a forty-five minute ride', 'length', 45],
    ['ett pass på fyrtio fem minuter', 'length', 45],
    ['set the room on fire sprints', 'sprints', undefined],
    ['fire sprints', 'sprints', 4],
  ] as [string, Field, unknown][])('%j', (text, field, value) => {
    expect(readRide(text)[field]).toBe(value)
  })
})
