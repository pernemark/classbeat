import { describe, expect, it } from 'vitest'
import type { Field } from './rideListed'
import { readRide } from './rideRead'
import { LOCALES, NAMES, POINTING, SENTENCES, STATEMENTS, TAKEN_BACK, TALK, TWO, type Kind, type Meant, type Reads, type Statements } from '../test/rideSentences'

// #1662: the text is read in the order it is written. Every kind of statement about a field stands before
// and after every other, in three languages, against what a person would understand: what is said last. The
// reader may leave that unread; it may never read anything else. After our own correction it reads it.

const COUNTED = new Set<Field>(['climbs', 'sprints', 'intervals'])

/** Whether what was read is what a person understands, or nothing. "Some" says no number, of a part that is wanted. */
function isRight(field: Field, read: unknown, meant: Meant): boolean {
  if (read === undefined || (field === 'sport' && read === 'cycling')) return true
  if (meant === 'refused') return read === (field === 'music' ? 'none' : 0)
  return read === meant || (COUNTED.has(field) && read === 'some')
}

describe.each(LOCALES)('two statements about one field, %s', (locale) => {
  const fields = Object.entries(STATEMENTS[locale]) as [Field, Statements][]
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

describe.each(LOCALES)('a refusal that points back, %s', (locale) => {
  const { refuse, one, several, around, statements } = POINTING[locale]
  it('leaves what stands before it unread, whatever words stand around it', { timeout: 60_000 }, () => {
    const wrong: string[] = []
    let count = 0
    const check = (text: string, fields: readonly Field[]) => {
      count += 1
      const read = readRide(text)
      for (const field of fields) if (read[field] !== undefined) wrong.push(`${text} -> ${field} ${String(read[field])}`)
    }
    for (const r of refuse) {
      for (const p of [...one, ...several]) {
        for (const pattern of around) {
          const refusal = pattern.replace('{r}', r).replace('{p}', p)
          statements.forEach((first, i) => {
            const n = (i + 1) % statements.length
            const names = [NAMES[i]!, NAMES[n]!]
            check(`${first}. ${refusal}.`, [names[0]!])
            // "it" is of the nearest clause; "them" is every part; "both" and "everything" are both of them
            const gone = (one as readonly string[]).includes(p) ? [names[1]!] : TWO.includes(p) ? names : names.filter((name) => name !== 'length')
            check(`${first}. ${statements[n]!}. ${refusal}.`, gone)
          })
        }
      }
    }
    expect(wrong.slice(0, 10)).toEqual([])
    expect(count).toBeGreaterThan(4000)
  })
})

describe('the sentences', () => {
  it.each(SENTENCES)('%j', (text, reads) => {
    const read: Reads = readRide(text)
    for (const [field, value] of Object.entries(reads)) expect(read[field as Field] ?? null, field).toBe(value)
  })

  it.each(LOCALES)('of ordinary talk in %s keep every chip', (locale) => {
    const wish = { en: '45 min with 3 climbs', sv: '45 min med 3 backar', da: '45 min med 3 bakker' }[locale]
    for (const said of TALK[locale]) {
      for (const text of [`${wish}. ${said}.`, `${wish}, ${said.toLowerCase()}`]) {
        expect(readRide(text), text).toMatchObject({ length: 45, climbs: 3 })
      }
    }
  })
})
