import { describe, expect, it } from 'vitest'
import { levelAt } from './rideLevel_calc'

const STEPS = [
  { length: 1, level: 0.2 },
  { length: 3, level: 0.8 },
]

describe('levelAt', () => {
  it.each([
    [0, 0.2],
    [0.24, 0.2],
    [0.25, 0.8],
    [1, 0.8],
    [2, 0.8],
  ])('at %s of the ride', (fraction, level) => {
    expect(levelAt(STEPS, fraction)).toBe(level)
  })

  it('is 0 for an empty ride', () => {
    expect(levelAt([], 0.5)).toBe(0)
  })
})
