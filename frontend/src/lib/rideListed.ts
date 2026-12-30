// What the start screen says about a sketch (#1662): the list of what was read and what was assumed,
// and the sketch as the plan and the sport select allow it to be drawn. Pure; nothing here is sent.

import type { RideSketch } from './rideSketch'
import type { PartKind } from './rideWords'
import type { Sport } from './sportWords'

export type Field = 'length' | PartKind | 'finish' | 'build' | 'effort' | 'steady' | 'sport' | 'music'

export interface Listed {
  field: Field
  /** Minutes, a count, an effort, "running", "named" or "none"; true for a yes. */
  value: number | string | true
}

const ORDER: readonly Field[] = ['sport', 'length', 'climbs', 'sprints', 'finish', 'intervals', 'build', 'effort', 'steady', 'music']

/**
 * What the words said, in a fixed order. Cycling is the sport unless the words say running. A part named
 * without a number is not listed here: it shows once, with the number chosen for it (`assumedList`).
 */
export function readList({ read }: RideSketch): Listed[] {
  return ORDER.flatMap((field) => {
    const value = read[field]
    // typed "no music" is not read so by the server (#1137), so it is never listed as read
    return value === undefined || value === 'some' || value === 'none' || (field === 'sport' && value !== 'running') ? [] : [{ field, value }]
  })
}

/** What the sketch assumes where the words say nothing. */
export function assumedList({ assumed }: RideSketch): Listed[] {
  return (['length', 'climbs', 'sprints', 'intervals', 'effort'] as const).flatMap((field) => {
    const value = assumed[field]
    return value === undefined ? [] : [{ field, value }]
  })
}

export interface DrawnRide {
  profile: [zone: number, seconds: number][]
  minutes: number
  sport: Sport
  /** The plan's longest class, when the words ask for a longer one. */
  over: number | null
}

/**
 * The sketch as it is drawn and named: an assumed length is never above the plan's longest class (a
 * read one is, and is said to be), and a running class has MOWL's five zones.
 */
export function drawnRide(sketch: RideSketch, maxMinutes: number | null, sport: Sport): DrawnRide {
  const asked = sketch.profile.reduce((sum, [, seconds]) => sum + seconds, 0) / 60
  const tooLong = maxMinutes !== null && asked > maxMinutes
  const cut = tooLong && sketch.read.length === undefined ? maxMinutes / asked : 1
  const top = sport === 'running' ? 5 : 7
  return {
    profile: sketch.profile.map(([zone, seconds]) => [Math.min(zone, top), seconds * cut]),
    minutes: Math.round(asked * cut),
    sport,
    over: tooLong && sketch.read.length !== undefined ? maxMinutes : null,
  }
}
