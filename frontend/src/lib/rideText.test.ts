import { describe, expect, it } from 'vitest'
import { DOUBT_SIGNS } from './rideDoubt'
import { NEUTRAL } from './rideNeutral'
import { readRide, type RideReading } from './rideRead'
import { MAX_CHARS, tokens } from './rideTokens'
import * as vocabulary from './rideWords'
import { sportHint } from './sportHint'

// #1662: the same words written another way read the same. The odd signs are written as escapes.

type Read = Omit<RideReading, 'sport'>
type Row = [string, Read]

const check = (text: string, expected: Read) => expect(readRide(text)).toEqual({ sport: 'cycling', ...expected })
const NBSP = '\u00A0'

describe('accents', () => {
  it.each(['a', '\u00E0', '\u00E1', '\u00E2', 'a\u0300', 'a\u0301', 'a\u0302', '\u00C1'])('links a group with "%s"', (link) => {
    check(`3 sæt ${link} 4 spurter`, { sprints: 'some' })
    check(`Jeg vil have 3 sæt ${link} 4 spurter, 45 min`, { length: 45, sprints: 'some' })
    check(`3 blokke ${link} 4 spurter`, { sprints: 'some' })
    check(`2 sæt ${link} 3 bakker`, { climbs: 'some' })
    check(`3 sæt ${link} 20 minutter`, {})
    check(`3 set ${link} 20 minuter`, {})
    check(`3 flurbs ${link} 4 sprints`, { sprints: 'some' })
  })

  it.each<Row>([
    ['kun \u00E9n bakke', { climbs: 1 }],
    ['op til \u00E9n time', {}],
    ['45 minutter med \u00E9n bakke', { length: 45, climbs: 1 }],
    ['\u00E9n times hold', { length: 60 }],
    ['kun \u00E8n bakke', { climbs: 1 }],
    ['ett pass med \u00E9tt intervall', { intervals: 1 }],
    // the article is still no link
    ['I want to do a 3 climb class', { climbs: 3 }],
  ])('are no other word: %j', check)
})

describe('letters', () => {
  const lists = Object.values(vocabulary).flatMap((list) => {
    if (list instanceof Map) return [...(list as ReadonlyMap<string, number>).keys()]
    if (list instanceof Set) return [...(list as ReadonlySet<string>)]
    return Array.isArray(list) ? list : Object.values(list).flatMap((some) => [...(some as Iterable<string>)])
  })
  const all = [...new Set([...lists, ...DOUBT_SIGNS, ...NEUTRAL])].filter((word) => /^[\p{L}']+$/u.test(word))

  it('keeps every word of the vocabulary whole, composed or not', () => {
    expect(all.length).toBeGreaterThan(700)
    expect(all.filter((word) => /[åäöæø]/.test(word)).length).toBeGreaterThan(100)
    for (const word of all) {
      expect(tokens(word).join(' '), word).toBe(word)
      expect(tokens(word.normalize('NFD')).join(' '), word).toBe(word)
    }
  })

  it.each<Row>([
    ['45 min, åtta spurter, hårt', { length: 45, sprints: 8, effort: 'hard' }],
    ['en timme, lätt, utan låtar', { length: 60, effort: 'easy', music: 'none' }],
    ['undgå 3 bakker', {}],
    ['för många spurter', {}],
    ['bakketræning, hver bakke hårdere', { climbs: 'some', build: true }],
  ])('typed as a letter and a mark: %j', (text, expected) => {
    check(text, expected)
    check(text.normalize('NFD'), expected)
  })

  it('are told apart from the plain ones', () => {
    expect(tokens('gora latt hart')).toEqual(['gora', 'latt', 'hart'])
    check('hart', {})
  })

  it('name the sport too', () => {
    for (const text of ['30 min löpning', 'ett löppass', 'löpträning']) {
      expect(sportHint(text.normalize('NFD')), text).toBe('running')
      expect(readRide(text.normalize('NFD')).sport, text).toBe('running')
    }
  })

  it('are counted composed at the limit', () => {
    const text = `${'å '.repeat(MAX_CHARS / 2 - 10)}, 3 backar`
    expect(readRide(text).climbs).toBe(3)
    expect(readRide(text.normalize('NFD'))).toEqual(readRide(text))
    // and the sport is read from the same part
    const run = `${'å '.repeat(MAX_CHARS / 2 - 10)}löpning`
    expect(readRide(run.normalize('NFD')).sport).toBe('running')
  })
})

describe('signs', () => {
  it.each(["'", '\u2019', '\u2018', '\u02BC', '\u2032', '\u00B4', '`'])('reads the apostrophe %s', (sign) => {
    check(`don${sign}t do 8 sprints`, {})
    check(`I${sign}d like 3 climbs`, { climbs: 3 })
    check(`I${sign}d like sprints`, { sprints: 'some' })
    check(`45${sign}, hard`, { length: 45, effort: 'hard' })
    check(`${sign}sprints${sign}`, { sprints: 'some' })
  })

  it.each(['-', '\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015', '\u2212'])('reads the dash %s', (sign) => {
    // a range says no one number, so it is read as none
    check(`45${sign}50 min, 5 ${sign} 7 sprints`, { sprints: 'some' })
    check(`45 min ${sign} three climbs`, { climbs: 3 })
    check(`a 45${sign}minute class with a warm${sign}up`, { length: 45 })
  })

  it.each(['x', 'X', '\u00D7'])('reads the multiplication sign %s', (sign) => {
    check(`8 ${sign} 30 sec sprints`, { sprints: 8 })
    check(`8${sign}30s sprints`, { sprints: 8 })
    check(`sprints ${sign} 8`, { sprints: 8 })
    check(`3 flurbs ${sign} 4 sprints`, { sprints: 'some' })
    check(`4 sprints ${sign} 3`, { sprints: 'some' })
    check(`20 min ${sign} 3`, {})
    check(`3 ${sign} 20 min`, {})
    check(`to flurber ${sign} 4 spurter`, { sprints: 'some' })
  })

  it('reads the multiplication sign without spaces', () => {
    check('sprints\u00D78', { sprints: 8 })
    check('4 sprints\u00D73', { sprints: 'some' })
  })

  it.each([' ', NBSP, '\u202F', '\u2009', '\uFEFF', '\t'])('reads the space %j', (space) => {
    check(`45${space}min${space}med${space}3${space}backar`, { length: 45, climbs: 3 })
    check(`3${space}sæt${space}á${space}4${space}spurter`, { sprints: 'some' })
  })
})
