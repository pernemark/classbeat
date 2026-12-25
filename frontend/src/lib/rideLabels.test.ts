import { describe, expect, it } from 'vitest'
import { LEVEL_CLASSES, LEVEL_WIDTHS, MARKER_PX, START_PX, markerLevels, minuteTicks, startLevels } from './rideLabels'

const shown = (total: number, level: number) => minuteTicks(total).filter((t) => t.level <= level).map((t) => t.minutes)

describe('minuteTicks', () => {
  it.each([
    [20 * 60, 0, [5, 10, 15]],
    [45 * 60, 0, [10, 20, 30, 40]],
    [45 * 60, 2, [5, 10, 15, 20, 25, 30, 35, 40]],
    [75 * 60, 0, [20, 40, 60]],
    [75 * 60, 1, [10, 20, 30, 40, 50, 60, 70]],
  ])('a class of %i s at level %i', (total, level, minutes) => {
    expect(shown(total, level)).toEqual(minutes)
  })

  it.each([20, 30, 45, 60, 75, 180])('labels of a %i minute class never touch at any width', (minutes) => {
    LEVEL_WIDTHS.forEach((width, level) => {
      const places = minuteTicks(minutes * 60).filter((t) => t.level <= level).map((t) => t.share * width)
      for (let i = 1; i < places.length; i++) expect(places[i]! - places[i - 1]!).toBeGreaterThanOrEqual(40)
      for (const at of places) expect(width - at).toBeGreaterThanOrEqual(20)
    })
  })

  it('has a class for every level, the widths in rem', () => {
    expect(LEVEL_CLASSES).toHaveLength(LEVEL_WIDTHS.length)
    LEVEL_WIDTHS.slice(1).forEach((width, i) => expect(LEVEL_CLASSES[i + 1]).toBe(`hidden @min-[${String(width / 16)}rem]:inline`))
  })
})

describe('markerLevels', () => {
  const sprints = Array.from({ length: 12 }, (_, i) => ({ share: 0.3 + i * 0.033, rank: 2 }))

  it('never lets two markers touch at any width, and shows all where there is room', () => {
    const levels = markerLevels(sprints)
    LEVEL_WIDTHS.forEach((width, level) => {
      const places = sprints.filter((_, i) => levels[i] !== null && levels[i]! <= level).map((s) => s.share * width)
      for (let i = 1; i < places.length; i++) expect(places[i]! - places[i - 1]!).toBeGreaterThanOrEqual(MARKER_PX)
    })
    expect(levels.filter((l) => l !== null)).toHaveLength(12)
    expect(levels.filter((l) => l === 0).length).toBeLessThan(12)
  })

  it('places the lower rank first', () => {
    expect(markerLevels([{ share: 0.5, rank: 2 }, { share: 0.52, rank: 0 }])).toEqual([3, 0])
    expect(markerLevels([{ share: 0.5, rank: 2 }, { share: 0.51, rank: 0 }])).toEqual([null, 0])
  })
})

describe('startLevels', () => {
  // Five one-minute parts in a row in a 30 minute class, then longer ones.
  const starts = [0, 22, 23, 24, 25, 26, 44].map((minute) => minute / 45)

  it('never lets two starts run together at any width, and keeps the last one inside', () => {
    const levels = startLevels(starts)
    LEVEL_WIDTHS.forEach((width, level) => {
      const places = starts.filter((_, i) => levels[i] !== null && levels[i]! <= level).map((share) => share * width)
      for (let i = 1; i < places.length; i++) expect(places[i]! - places[i - 1]!).toBeGreaterThanOrEqual(START_PX)
      for (const at of places) expect(width - at).toBeGreaterThanOrEqual(START_PX)
    })
    expect(levels[0]).toBe(0)
    expect(levels.filter((level) => level === null).length).toBeGreaterThan(0)
  })

  it('says every start where there is room', () => {
    expect(startLevels([0, 0.25, 0.5, 0.75])).toEqual([0, 0, 0, 0])
  })
})
