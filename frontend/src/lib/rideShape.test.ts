import { describe, expect, it } from 'vitest'
import { rideShape, type RideStep } from './rideShape'

const BOX = { width: 100, base: 100, rise: 80, slant: 2 }
const steps = (...of: [number, number][]): RideStep[] => of.map(([length, level]) => ({ length, level }))

describe('rideShape', () => {
  it.each([
    ['one step', steps([10, 0.5]), [[0, 100, 60]]],
    ['two steps by their lengths', steps([30, 0.5], [70, 1]), [[0, 30, 60], [30, 100, 20]]],
    ['a part of no length is left out', steps([50, 0.5], [0, 1], [50, 0.25]), [[0, 50, 60], [50, 100, 80]]],
    ['a level is kept inside the ride', steps([1, 2], [1, -1]), [[0, 50, 20], [50, 100, 100]]],
    ['nothing', steps(), []],
  ])('places each bar where it starts and ends: %s', (_name, input, bars) => {
    expect(rideShape(input, BOX).bars.map((b) => [b.x0, b.x1, b.top])).toEqual(bars)
  })

  it('draws one path along the whole top, with a slanted shoulder across each boundary', () => {
    const shape = rideShape(steps([50, 0.25], [50, 1]), BOX)
    expect(shape.outline).toBe('M0 80H48L50 50L52 20H100')
    expect(shape.bars.map((b) => b.d)).toEqual(['M0 100V80L0 80H48L50 50V100Z', 'M50 100V50L52 20H100L100 20V100Z'])
  })

  it('has no capped outline while every part is wide enough', () => {
    const shape = rideShape(steps([50, 0.25], [50, 1]), BOX)
    expect([shape.capped, shape.sides]).toEqual([null, []])
  })

  it('inks only the tops beside a part under 5 px on a phone, and names the side the taller one shows', () => {
    // Parts of 1 in 100 are 3 px of a phone's plot.
    const shape = rideShape(steps([49, 0.25], [1, 1], [50, 0.25]), BOX)
    expect(shape.capped).toBe('M0 80H49M49 20H50M50 80H100')
    expect(shape.sides).toEqual([
      { bar: 1, d: 'M49 80L49 50L49 20' },
      { bar: 1, d: 'M50 20L50 50L50 80' },
    ])
  })

  it('keeps the shoulders between the wide parts of a ride with a short one', () => {
    const shape = rideShape(steps([40, 0.25], [59, 0.5], [1, 1]), BOX)
    expect(shape.capped).toBe('M0 80H38L40 70L42 60H99M99 20H100')
    expect(shape.sides).toEqual([{ bar: 2, d: 'M99 60L99 40L99 20' }])
  })

  it.each([
    ['30 s in 48 minutes', [1440, 30, 1410], 480],
    ['20 s in 79 minutes', [2360, 20, 2360], 1185],
  ])('says from which plot width no part is narrow: %s', (_name, lengths, from) => {
    expect(rideShape(lengths.map((length) => ({ length, level: 0.5 })), BOX).wideFrom).toBe(from)
  })

  it('keeps a short sprint a peak of its own, upright and as wide as it is long', () => {
    // A 30 s sprint in 45 minutes: 3 px of a phone's plot.
    const shape = rideShape(steps([1335, 0.2], [30, 0.8], [1335, 0.2]), { ...BOX, width: 1000, slant: 3 })
    const sprint = shape.bars[1]!
    expect(sprint.x1 - sprint.x0).toBeCloseTo(1000 / 90, 5)
    expect(shape.capped).toContain(`M${sprint.x0.toFixed(2)} 36H${sprint.x1.toFixed(2)}`)
  })

  it('can stand beside a margin and reach past the last step', () => {
    const shape = rideShape(steps([50, 1]), { ...BOX, x: 10, total: 100 })
    expect(shape.bars[0]).toMatchObject({ x0: 10, x1: 60 })
    expect(shape.outline).toBe('M10 20H60')
  })

  it('is empty without time', () => {
    expect(rideShape(steps([0, 1]), BOX)).toEqual({ bars: [], outline: '', tops: [], capped: null, sides: [], wideFrom: 0 })
  })
})

describe('the outline in pieces', () => {
  const box = { width: 100, base: 50, rise: 40, slant: 2 }

  it('draws, piece by piece, the same line as the whole outline', () => {
    const shape = rideShape([{ length: 1, level: 0.2 }, { length: 1, level: 0.8 }, { length: 1, level: 0.4 }], box)
    expect(shape.tops).toHaveLength(3)
    // Each later piece starts where the one before ended, so the pieces make the outline without its moves.
    const joined = shape.tops.map((d, i) => (i === 0 ? d : d.replace(/^M[^LH]+/, ''))).join('')
    expect(joined).toBe(shape.outline)
  })
})
