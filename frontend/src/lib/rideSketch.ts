// A rough picture of the ride the words ask for (ADR 0043 section 5): what was read, what was
// assumed where the words say nothing, and a profile in [zone, seconds] pairs whose seconds add up
// to the length. Pure. It is never sent and never decides. No display text, and music is never
// assumed.

import { readRide, type Count, type RideReading } from './rideRead'
import type { Effort, PartKind } from './rideWords'

/** The backend's default length and effort (`interpret_policy`). */
const DEFAULT_LENGTH = 45
const DEFAULT_EFFORT: Effort = 'moderate'
/** How many parts to draw when they are named without a number. */
const DEFAULT_COUNT: Record<PartKind, number> = { climbs: 3, sprints: 6, intervals: 4 }

export interface RideAssumed {
  length?: number
  effort?: Effort
  climbs?: number
  sprints?: number
  intervals?: number
}

export interface RideSketch {
  read: RideReading
  assumed: RideAssumed
  profile: [number, number][]
}

interface Plan {
  length: number
  effort: Effort
  counts: Record<PartKind, number>
}

function fill(read: RideReading, assumed: RideAssumed): Plan {
  const length = read.length ?? (assumed.length = DEFAULT_LENGTH)
  const effort = read.effort ?? (assumed.effort = DEFAULT_EFFORT)
  const counts = { climbs: 0, sprints: 0, intervals: 0 }
  const kinds = ['climbs', 'sprints', 'intervals'] as const
  const give = (kind: PartKind, count: Count | undefined) => {
    if (count === 'some') counts[kind] = assumed[kind] = DEFAULT_COUNT[kind]
    else counts[kind] = count ?? 0
  }
  for (const kind of kinds) give(kind, read[kind])
  // Words that name no part and ask for nothing steady: intervals are assumed.
  if (kinds.every((kind) => read[kind] === undefined) && !read.steady && !read.finish) give('intervals', 'some')
  return { length, effort, counts }
}

/** The items spread evenly through each other, in order. */
function mix(groups: PartKind[][]): PartKind[] {
  return groups
    .flatMap((group) => group.map((kind, i) => ({ kind, at: (i + 0.5) / group.length })))
    .sort((a, b) => a.at - b.at)
    .map(({ kind }) => kind)
}

/** Weights to whole seconds, each at least one, that add up to `total` (at least `weights.length`). */
function apportion(weights: number[], total: number): number[] {
  const all = weights.reduce((sum, weight) => sum + weight, 0)
  let so = 0
  let given = 0
  return weights.map((weight, i) => {
    so += weight
    const upTo = Math.min(Math.max(Math.round((so / all) * total), given + 1), total - (weights.length - i - 1))
    const share = upTo - given
    given = upTo
    return share
  })
}

/** The parts of a ride and how long each is compared with the others. */
function shape(read: RideReading, plan: Plan): [zone: number, weight: number][] {
  const top = read.sport === 'running' ? 5 : 7 // MOWL's zones (lib/profile.zoneCount imports the catalogue)
  const level = { easy: 0, moderate: 1, hard: 2 }[plan.effort]
  const base = read.steady ? (plan.effort === 'hard' ? 3 : 2) : 2 + Math.min(level, 1)
  const peak: Record<PartKind, number> = {
    climbs: 3 + level,
    intervals: 3 + level,
    sprints: plan.effort === 'easy' ? 5 : top,
  }
  const seconds: Record<PartKind, number> = { climbs: 240, intervals: 150, sprints: 30 }
  const { climbs, sprints, intervals } = plan.counts
  const efforts = mix([
    Array<PartKind>(climbs).fill('climbs'),
    Array<PartKind>(intervals).fill('intervals'),
    // a sprint finish is one of the sprints asked for, else one more
    Array<PartKind>(Math.max(sprints - (read.finish ? 1 : 0), 0)).fill('sprints'),
  ])
  const last = efforts.length - 1
  const body: [number, number][] = efforts.flatMap((kind, i): [number, number][] => {
    const rise = read.build && last > 0 ? Math.round((i / last) * 2) - 1 : 0
    const zone = Math.min(Math.max(peak[kind] + rise, 2), top)
    return [
      [base, 90],
      [zone, seconds[kind]],
      [1, 60],
    ]
  })
  if (body.length === 0) {
    // one long stretch; "each harder" makes it climb in steps
    if (read.build) body.push([base, 400], [Math.min(base + 1, top), 400], [Math.min(base + 2, top), 400])
    else body.push([base, 1200])
  }
  if (read.finish) body.push([base, 90], [top, 45])
  return [[1, 240], [2, 240], ...body, [1, 300]]
}

export function sketchRide(text: string): RideSketch {
  const read = readRide(text)
  const assumed: RideAssumed = {}
  const plan = fill(read, assumed)
  const parts = shape(read, plan)
  const seconds = apportion(
    parts.map(([, weight]) => weight),
    plan.length * 60,
  )
  return { read, assumed, profile: parts.map(([zone], i) => [zone, seconds[i] ?? 0]) }
}
