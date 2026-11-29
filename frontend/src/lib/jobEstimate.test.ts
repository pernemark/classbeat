import { describe, expect, it } from 'vitest'
import { clock, estimate, stepTimes, typicalSeconds } from './jobEstimate'

const STEPS = [{ stage: 'music' }, { stage: 'design' }] // typical 60 s and 150 s

describe('typicalSeconds', () => {
  it('knows the stages and gives an unknown one the default', () => {
    expect(typicalSeconds('design')).toBe(150)
    expect(typicalSeconds('music')).toBe(60)
    expect(typicalSeconds('no_such_stage')).toBe(60)
  })
})

describe('stepTimes', () => {
  it('times each step to the start of the next and the last one to now, in whole seconds', () => {
    const starts = [
      { stage: 'music', at: 1_000_000 },
      { stage: 'design', at: 1_052_400 },
    ]
    expect(stepTimes(starts, 1_100_000)).toEqual([
      { stage: 'music', seconds: 52 },
      { stage: 'design', seconds: 48 },
    ])
  })

  it('says null for a step whose time or whose successor time is unknown, and never a negative figure', () => {
    expect(stepTimes([{ stage: 'music', at: null }], 5000)).toEqual([{ stage: 'music', seconds: null }])
    expect(
      stepTimes(
        [
          { stage: 'music', at: 1000 },
          { stage: 'design', at: null },
        ],
        5000,
      ),
    ).toEqual([
      { stage: 'music', seconds: null },
      { stage: 'design', seconds: null },
    ])
    // The browser's clock behind the server's: clamped to zero.
    expect(stepTimes([{ stage: 'music', at: 10_000 }], 4000)).toEqual([{ stage: 'music', seconds: 0 }])
  })
})

describe('estimate', () => {
  it('counts the rest of the current step and every step after it', () => {
    expect(estimate(STEPS, 'music', 10)).toEqual({ secondsLeft: 50 + 150, slow: false })
    expect(estimate(STEPS, 'design', 50)).toEqual({ secondsLeft: 100, slow: false })
  })

  it('treats an unknown elapsed time as just started and a step at its typical length as not slow', () => {
    expect(estimate(STEPS, 'music', null)).toEqual({ secondsLeft: 60 + 150, slow: false })
    expect(estimate(STEPS, 'music', 60)).toEqual({ secondsLeft: 150, slow: false })
  })

  it('counts all the steps when the current stage is not one of them', () => {
    expect(estimate(STEPS, null, null)).toEqual({ secondsLeft: 210, slow: false })
    expect(estimate(STEPS, 'elsewhere', 5)).toEqual({ secondsLeft: 210, slow: false })
  })

  it('says a step past its typical length is slow and counts only the steps after it', () => {
    expect(estimate(STEPS, 'music', 61)).toEqual({ secondsLeft: 150, slow: true })
  })

  it('says slow with no figure when the slow step is the last one (never a negative or made-up time)', () => {
    expect(estimate(STEPS, 'design', 151)).toEqual({ secondsLeft: null, slow: true })
  })
})

describe('clock', () => {
  it('writes minutes and seconds and never a negative time', () => {
    expect(clock(65)).toBe('1:05')
    expect(clock(760)).toBe('12:40')
    expect(clock(0)).toBe('0:00')
    expect(clock(-5)).toBe('0:00')
    expect(clock(59.6)).toBe('1:00')
  })
})
