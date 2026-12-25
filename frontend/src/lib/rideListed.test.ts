import { describe, expect, it } from 'vitest'
import { assumedList, drawnRide, readList } from './rideListed'
import { sketchRide } from './rideSketch'

describe('what is listed', () => {
  it('keeps what was read apart from what was assumed, and leaves out what was not read', () => {
    const sketch = sketchRide('hard, 3 climbs, something nice')
    expect(readList(sketch).map((i) => [i.field, i.value])).toEqual([
      ['climbs', 3],
      ['effort', 'hard'],
    ])
    expect(assumedList(sketch).map((i) => [i.field, i.value])).toEqual([['length', 45]])
  })

  it('shows a part named without a number once, with the number chosen for it', () => {
    const sketch = sketchRide('sprints and 2 climbs, hard')
    expect(readList(sketch).map((i) => i.field)).toEqual(['climbs', 'effort'])
    expect(assumedList(sketch)).toContainEqual({ field: 'sprints', value: 6 })
  })

  it('names the sport only when the words say running', () => {
    expect(readList(sketchRide('a ride')).map((i) => i.field)).not.toContain('sport')
    expect(readList(sketchRide('a run'))[0]).toEqual({ field: 'sport', value: 'running' })
  })
})

describe('what is drawn', () => {
  it('says that a read length is above the plan, and draws it as read', () => {
    expect(drawnRide(sketchRide('90 minute ride'), 45, 'cycling')).toMatchObject({ minutes: 90, over: 45 })
    expect(drawnRide(sketchRide('30 minute ride'), 45, 'cycling')).toMatchObject({ minutes: 30, over: null })
  })

  it('keeps an assumed length within the plan', () => {
    const drawn = drawnRide(sketchRide('3 climbs'), 30, 'cycling')
    expect(drawn).toMatchObject({ minutes: 30, over: null })
    expect(Math.round(drawn.profile.reduce((sum, [, s]) => sum + s, 0))).toBe(1800)
    expect(drawnRide(sketchRide('3 climbs'), null, 'cycling').minutes).toBe(45)
  })

  it('gives a running class five zones', () => {
    const sketch = sketchRide('hard sprints')
    expect(Math.max(...drawnRide(sketch, null, 'cycling').profile.map(([z]) => z))).toBe(7)
    expect(Math.max(...drawnRide(sketch, null, 'running').profile.map(([z]) => z))).toBe(5)
  })
})
