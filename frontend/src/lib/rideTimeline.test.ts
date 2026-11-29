import { describe, expect, it } from 'vitest'
import type { InterpretationItem } from '../api/interpretationItems'
import { readLength, rideParts, starts } from './rideTimeline'

const item = (path: string, value: unknown, extra: Partial<InterpretationItem> = {}): InterpretationItem => ({
  path,
  origin: 'explicit',
  reasonCode: null,
  value,
  quote: null,
  ...extra,
})
const shape = (n: number, value: unknown, extra: Partial<InterpretationItem> = {}) => item(`shape.${String(n)}`, value, extra)

describe('readLength', () => {
  it('reads a whole number of minutes from 1 to 300 and nothing else', () => {
    expect(readLength([item('length_min', 45)])).toBe(45)
    expect(readLength([item('length_min', 300)])).toBe(300)
    for (const bad of [0, -5, 301, 45.5, '45', null]) expect(readLength([item('length_min', bad)])).toBeNull()
  })

  it('ignores a length classbeat did not do as asked', () => {
    expect(readLength([item('length_min', 90, { origin: 'not_as_asked' })])).toBeNull()
    expect(readLength([])).toBeNull()
  })
})

describe('rideParts', () => {
  it('is null for a reading with no parts', () => {
    expect(rideParts([])).toBeNull()
    expect(rideParts([item('length_min', 45), item('climbs', 2)])).toBeNull()
    expect(rideParts([shape(0, { kind: 'bogus' })])).toBeNull()
    expect(rideParts([shape(0, { kind: 'climb' }, { origin: 'not_as_asked' })])).toBeNull()
  })

  it('puts the parts in the order of their index, with the instructor\'s words', () => {
    const parts = rideParts([
      shape(1, { kind: 'cooldown' }, { quote: 'ease off' }),
      shape(0, { kind: 'warmup' }, { quote: 'start easy' }),
    ])!
    expect(parts.map((p) => p.id)).toEqual(['shape.0.0', 'shape.1.1'])
    expect(parts.map((p) => p.quote)).toEqual(['start easy', 'ease off'])
    expect(parts.every((p) => !p.added)).toBe(true)
  })

  it('adds a warm-up first and a cool-down last when the request names none, marked as added', () => {
    const parts = rideParts([shape(0, { kind: 'climb' })])!
    expect(parts.map((p) => [p.id, p.added])).toEqual([
      ['added.warmup', true],
      ['shape.0.0', false],
      ['added.cooldown', true],
    ])
    expect(parts[0]!.quote).toBeNull()
  })

  it('adds only what is missing', () => {
    const parts = rideParts([shape(0, { kind: 'warmup' }), shape(1, { kind: 'climb' })])!
    expect(parts.map((p) => p.id)).toEqual(['shape.0.0', 'shape.1.1', 'added.cooldown'])
  })

  it('uses a part\'s own minutes and shares the rest of the class by weight among the others', () => {
    const parts = rideParts([
      item('length_min', 45),
      shape(0, { kind: 'warmup', minutes: 5 }),
      shape(1, { kind: 'climb' }), // weight 9
      shape(2, { kind: 'efforts' }), // weight 10
      shape(3, { kind: 'cooldown', minutes: 5 }),
    ])!
    expect(parts.map((p) => p.minutes)).toEqual([5, (35 * 9) / 19, (35 * 10) / 19, 5])
    expect(parts.reduce((sum, p) => sum + p.minutes, 0)).toBeCloseTo(45)
  })

  it('shares the weights among all open parts when the reading has no length', () => {
    const parts = rideParts([shape(0, { kind: 'warmup' }), shape(1, { kind: 'flat' })])!
    // warmup 10, flat 7, added cooldown 5: each part gets its weight in minutes.
    expect(parts.map((p) => p.minutes)).toEqual([10, 7, 5])
  })

  it('gives every open part at least a minute when the named parts fill the class', () => {
    const parts = rideParts([
      item('length_min', 10),
      shape(0, { kind: 'warmup', minutes: 20 }),
      shape(1, { kind: 'climb' }),
      shape(2, { kind: 'cooldown', minutes: 5 }),
    ])!
    expect(parts[1]!.minutes).toBe(1)
  })

  it('draws a harder part higher and in a higher zone, and a recovery in zone 1', () => {
    const [, hard, easy, recovery] = rideParts([
      shape(0, { kind: 'warmup' }),
      shape(1, { kind: 'efforts', effort: 'hard' }),
      shape(2, { kind: 'climb', effort: 'easy' }),
      shape(3, { kind: 'recovery' }),
      shape(4, { kind: 'cooldown' }),
    ])!
    expect(hard).toMatchObject({ level: 100, zone: 5 })
    expect(easy).toMatchObject({ level: 52, zone: 3 })
    expect(recovery).toMatchObject({ level: 30, zone: 1 })
    expect(hard!.level).toBeGreaterThan(easy!.level)
  })

  it('names each part from the catalogue', () => {
    const parts = rideParts([shape(0, { kind: 'warmup' })])!
    expect(parts[0]!.title).toMatch(/warm/i)
  })
})

describe('starts', () => {
  it('says where each part starts, in whole minutes', () => {
    const parts = rideParts([
      item('length_min', 40),
      shape(0, { kind: 'warmup', minutes: 10 }),
      shape(1, { kind: 'climb', minutes: 12 }),
      shape(2, { kind: 'cooldown', minutes: 10 }),
    ])!
    expect(starts(parts)).toEqual([0, 10, 22])
  })
})
