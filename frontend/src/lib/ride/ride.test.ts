import { describe, expect, it } from 'vitest'
import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import { beatsDue } from './beat_calc'
import { COLOUR_HOLD_MS, holdColour, type Held } from './hold_policy'
import { placeText } from './placeWords'
import { clampAt, keyTarget, knownBpm, placeAt, rideOf } from './place_calc'
import { MIN_RATE, REHEARSE_SEC, TICK_MS, advance, rehearseRate, startFrom, stepMs, stepOn } from './rehearse_calc'

const interval = (sec: number, zone: number) => ({ sec, zone, rpm: [60, 70] as [number, number], standing: false, cue: '' })
const SEGMENTS: DraftSegment[] = [
  { name: 'Warm up', kind: 'warmup', intervals: [interval(100, 2), interval(50, 3)] },
  { name: 'Nothing', kind: 'main', intervals: [] },
  { name: 'Climb', kind: 'main', intervals: [interval(200, 5)] },
]
const song = (title: string, startSec: number, bpm = 100): Song => ({
  position: 1, title, artist: 'A', role: 'warm_up', bpm, lengthSec: 100, startSec, isNew: false, cover: null, openSpotify: null,
})
const RIDE = rideOf(SEGMENTS, [song('Second', 120, 0), song('First', 0)])

describe('the place of a ride', () => {
  it.each([
    [0, 0, 'Warm up', 100, 'First'],
    [99.9, 0, 'Warm up', 1, 'First'],
    [100, 1, 'Warm up', 50, 'First'],
    [120, 1, 'Warm up', 30, 'Second'],
    [150, 2, 'Climb', 200, 'Second'],
    [349, 2, 'Climb', 1, 'Second'],
  ])('at %s s is interval %s of %s', (at, index, partName, left, title) => {
    const place = placeAt(RIDE, at)!
    expect([place.index, place.partName, place.left, place.song?.title]).toEqual([index, partName, left, title])
    expect(RIDE.partNames[place.part]).toBe(partName)
  })

  it('has no song before the first one, or without songs, and no tempo that is not known', () => {
    expect(placeAt(rideOf(SEGMENTS, [song('Late', 50)]), 10)!.song).toBeNull()
    expect(placeAt(rideOf(SEGMENTS, null), 10)!.song).toBeNull()
    expect(knownBpm(placeAt(RIDE, 10))).toBe(100)
    expect(knownBpm(placeAt(RIDE, 130))).toBeNull()
    expect(knownBpm(null)).toBeNull()
  })

  it('is no place in an empty class', () => {
    expect(placeAt(rideOf([], null), 0)).toBeNull()
  })

  it.each([
    [-5, 0],
    [20, 20],
    [350, 349],
    [9999, 349],
  ])('keeps %s inside the class', (at, expected) => {
    expect(clampAt(350, at)).toBe(expected)
  })

  it.each([
    [0, 'ArrowRight', 100],
    [130, 'ArrowRight', 150],
    [200, 'ArrowRight', 150],
    [130, 'ArrowLeft', 0],
    [0, 'ArrowDown', 0],
    [0, 'PageUp', 150],
    [200, 'PageDown', 0],
    [200, 'PageUp', 150],
    [200, 'Home', 0],
    [0, 'End', 150],
    [0, 'a', null],
  ])('from %s, %s goes to %s', (at, key, expected) => {
    expect(keyTarget(RIDE, at, key)).toBe(expected)
  })
})

describe('rehearsing', () => {
  it.each([600, 2700, 5400])('runs a class of %s s past in about a minute', (total) => {
    let at = 0
    let ms = 0
    for (let done = false; !done; ms += TICK_MS) ({ at, done } = advance(total, at, TICK_MS))
    expect(at).toBe(total - 1)
    expect(ms / 1000).toBeGreaterThan(REHEARSE_SEC - 1)
    expect(ms / 1000).toBeLessThan(REHEARSE_SEC + 1)
  })

  it('is never a real-time run', () => {
    expect(MIN_RATE).toBeGreaterThan(1)
    for (const total of [1, 30, 60, 90]) expect(rehearseRate(total)).toBeGreaterThanOrEqual(MIN_RATE)
  })

  it('does not jump after a tab that slept', () => {
    expect(advance(2700, 0, 60_000).at).toBeLessThan(30)
  })

  it.each([
    [0, 0],
    [1000, 1000],
    [2699, 0],
  ])('starts at %s from %s', (at, expected) => {
    expect(startFrom(2700, at)).toBe(expected)
  })

  it('steps from interval to interval and ends on the last second', () => {
    expect(stepOn(RIDE.bars, 350, 0)).toEqual({ at: 100, done: false })
    expect(stepOn(RIDE.bars, 350, 120)).toEqual({ at: 150, done: false })
    expect(stepOn(RIDE.bars, 350, 150)).toEqual({ at: 349, done: true })
  })
})

describe("the light's colour", () => {
  it.each<[string, Held, number, number, Held, number | null]>([
    ['the same colour', { zone: 2, since: 0 }, 2, 10, { zone: 2, since: 0 }, null],
    ['another, long after', { zone: 2, since: 0 }, 5, 1000, { zone: 5, since: 1000 }, null],
    ['another, at once', { zone: 2, since: 1000 }, 5, 1000, { zone: 2, since: 1000 }, COLOUR_HOLD_MS],
    ['another, too soon', { zone: 2, since: 1000 }, 5, 1300, { zone: 2, since: 1000 }, 34],
    ['another, just in time', { zone: 2, since: 1000 }, 5, 1000 + COLOUR_HOLD_MS, { zone: 5, since: 1334 }, null],
  ])('%s', (_, held, wanted, now, next, waitMs) => {
    expect(holdColour(held, wanted, now)).toEqual({ held: next, waitMs })
  })

  it('changes at most three times in any second, however fast the zones pass', () => {
    let held: Held = { zone: 1, since: Number.NEGATIVE_INFINITY }
    const changes: number[] = []
    for (let now = 0; now < 10_000; now += 7) {
      const next = holdColour(held, (Math.floor(now / 20) % 7) + 1, now)
      if (next.held.zone !== held.zone) changes.push(now)
      held = next.held
    }
    expect(changes.length).toBeGreaterThan(20)
    for (const from of changes) expect(changes.filter((at) => at >= from && at < from + 1000).length).toBeLessThanOrEqual(3)
  })
})

describe('a fixed cadence', () => {
  it('is said once', () => {
    const fixed: DraftSegment[] = [{ name: 'Flat', kind: 'main', intervals: [{ sec: 60, zone: 2, rpm: [60, 60], standing: false, cue: '' }] }]
    const text = placeText(placeAt(rideOf(fixed, null), 0)!, 0, 60, false)
    expect(text).toContain('60 turns a minute')
    expect(text).not.toContain('60 to 60')
  })
})

describe('the beat', () => {
  it.each<[number, number, number, number[], number]>([
    [0, 1.1, 120, [0, 0.5, 1], 1.5],
    [1.5, 1.4, 120, [], 1.5],
    [0, 1, 0, [], 1],
  ])('from %s until %s at %s BPM', (next, until, bpm, times, after) => {
    expect(beatsDue(next, until, bpm)).toEqual({ times, next: after })
  })
})

// #1688: with reduced motion 60 intervals took two minutes to rehearse, not about one.
describe('a step of reduced motion', () => {
  it.each([
    [1, 2000],
    [30, 2000],
    [40, 1500],
    [60, 1000],
    [200, 1000],
  ])('with %i intervals stands %i ms', (count, ms) => {
    expect(stepMs(count)).toBe(ms)
  })
})
