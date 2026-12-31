import { describe, expect, it } from 'vitest'
import da from './da'

// #1688, docs/i18n/glossary.md: the thing an instructor teaches is "hold" in Danish, never "klasse".
// "tidsklasse" (a kind of timing) is another word and stays.
describe('the Danish catalogue', () => {
  it('says "hold" for a class, never "klasse"', () => {
    const strings = Object.entries(da).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    expect(strings.length).toBeGreaterThan(1000)
    expect(strings.filter(([, text]) => /(?<![a-zæøå])klasse/i.test(text)).map(([key]) => key)).toEqual([])
  })
})
