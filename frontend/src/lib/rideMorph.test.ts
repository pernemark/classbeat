import { describe, expect, it } from 'vitest'
import { mixSteps, type MorphStep } from './rideMorph'

const step = (length: number, level: number, zone = 1): MorphStep => ({ length, level, zone })
const from = [step(60, 0.2), step(60, 0.6, 3)]
const to = [step(30, 0.2), step(30, 1, 5), step(60, 0.4, 2)]

describe('the way between two shapes', () => {
  it('starts at the old heights, ends at the new shape, and has both edges on the way', () => {
    const start = mixSteps(from, to, 0)
    expect(start.map((s) => [s.length, s.level])).toEqual([
      [0.25, 0.2],
      [0.25, 0.2],
      [0.5, 0.6],
    ])
    expect(mixSteps(from, to, 1)).toEqual(to)
    const middle = mixSteps(from, to, 0.5)
    expect(middle[1]!.level).toBeGreaterThan(0.2)
    expect(middle[1]!.level).toBeLessThan(1)
    expect(middle.reduce((sum, s) => sum + s.length, 0)).toBeCloseTo(1)
  })

  it('takes the new shape when there is none to come from', () => {
    expect(mixSteps([], to, 0.2)).toEqual(to)
  })
})
