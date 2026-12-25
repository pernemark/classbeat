import { describe, expect, it } from 'vitest'
import { isDense, rideShape, type RideStep } from './rideShape'

const BOX = { width: 100, base: 100, rise: 80, slant: 2 }
const steps = (...of: [number, number][]): RideStep[] => of.map(([length, level]) => ({ length, level }))

describe('isDense', () => {
  it.each([
    ['a long steady ride', [300, 2100, 300], false],
    ['30 s sprints in 48 minutes', [1440, 30, 1410], true],
    ['a part of no length', [600, 0, 600], false],
  ])('%s', (_name, lengths, dense) => {
    expect(isDense(lengths)).toBe(dense)
  })
})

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

  it('keeps a short sprint a peak of its own, with a flat top', () => {
    // A 30 s sprint in 45 minutes: far narrower than twice the slant.
    const shape = rideShape(steps([1335, 0.2], [30, 0.8], [1335, 0.2]), { ...BOX, width: 1000, slant: 3 })
    const sprint = shape.bars[1]!
    const run = (sprint.x1 - sprint.x0) / 4
    expect(sprint.x1 - sprint.x0).toBeCloseTo(1000 / 90, 5)
    expect(run).toBeLessThan(3)
    expect(shape.outline).toContain(`L${(sprint.x0 + run).toFixed(2)} 36H${(sprint.x1 - run).toFixed(2)}`)
  })

  it('can stand beside a margin and reach past the last step', () => {
    const shape = rideShape(steps([50, 1]), { ...BOX, x: 10, total: 100 })
    expect(shape.bars[0]).toMatchObject({ x0: 10, x1: 60 })
    expect(shape.outline).toBe('M10 20H60')
  })

  it('is empty without time', () => {
    expect(rideShape(steps([0, 1]), BOX)).toEqual({ bars: [], outline: '' })
  })
})
