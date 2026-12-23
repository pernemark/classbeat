import { describe, expect, it } from 'vitest'
import { clock } from './workout'
import { planRoll, reelPosition, reelStrip, type Cell, type Reel } from './odometer'

const reels = (cells: Cell[]) => cells.map((cell) => (cell.reel === null ? null : [cell.reel.start, cell.reel.end]))
const text = (cells: Cell[]) => cells.map((cell) => cell.char).join('')

describe('planRoll', () => {
  it('rolls forward for longer and backward for shorter, the short or long way the direction asks', () => {
    expect(reels(planRoll('45:00', '46:00', true))).toEqual([null, [5, 6], null, null, null])
    expect(reels(planRoll('46:00', '45:00', false))).toEqual([null, [6, 5], null, null, null])
    // Past nine: forward through 0, and backward through 9.
    expect(reels(planRoll('49:00', '50:00', true))).toEqual([[4, 5], [9, 10], null, null, null])
    expect(reels(planRoll('50:00', '49:00', false))).toEqual([[5, 4], [0, -1], null, null, null])
  })

  it('leaves what is not a digit and what already shows', () => {
    const cells = planRoll('45:00', '45:00', true)
    expect(reels(cells)).toEqual([null, null, null, null, null])
    expect(text(cells)).toBe('45:00')
    expect(planRoll('1:00:00', '1:00:01', true)[1]).toEqual({ char: ':', reel: null })
  })

  it('keeps each digit at its place from the right when the number gets longer or shorter', () => {
    // 59:59 to 1:00:00: units stay units, and the two new places start from 0.
    expect(reels(planRoll('59:59', '1:00:00', true))).toEqual([[0, 1], null, [5, 10], [9, 10], null, [5, 10], [9, 10]])
    expect(reels(planRoll('1:00:00', '59:59', false))).toEqual([[0, -5], [0, -1], null, [0, -5], [0, -1]])
    expect(reels(planRoll(clock(5999), clock(6000), true))).toEqual([[0, 1], [9, 10], [9, 10], null, [5, 10], [9, 10]])
  })

  it('starts an interrupted digit from where it is', () => {
    const positions = new Map([[3, 5.5]])
    expect(reels(planRoll('46:00', '47:00', true, positions))[1]).toEqual([5.5, 7])
    // Turned back half-way: down from there, not from the value it was heading to.
    expect(reels(planRoll('46:00', '45:00', false, positions))[1]).toEqual([5.5, 5])
    // Heading to 6 and now wanted where it already is: nothing to move.
    expect(reels(planRoll('46:00', '45:00', false, new Map([[3, 5]])))[1]).toBeNull()
    // A position past a turn of the column is the same digit.
    expect(reels(planRoll('46:00', '47:00', true, new Map([[3, 15.5]])))[1]).toEqual([15.5, 17])
  })
})

describe('reelStrip', () => {
  it('holds the digits passed, top to bottom, and says where the column starts and ends', () => {
    expect(reelStrip({ place: 0, start: 9, end: 11 })).toEqual({ digits: [9, 0, 1], from: -0, to: (-2 * 100) / 3 })
    expect(reelStrip({ place: 0, start: 0, end: -1 })).toEqual({ digits: [9, 0], from: -50, to: -0 })
    expect(reelStrip({ place: 0, start: 5.5, end: 7 })).toEqual({ digits: [5, 6, 7], from: (-0.5 * 100) / 3, to: (-2 * 100) / 3 })
  })

  it('knows where a reel is part of the way', () => {
    const reel: Reel = { place: 0, start: 4, end: 2 }
    expect([0, 0.25, 1].map((progress) => reelPosition(reel, progress))).toEqual([4, 3.5, 2])
  })
})
