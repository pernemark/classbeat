import type { EditOp, EditStepOp } from '../../api/classEdits'
import { attributesLocked, timingLocked, type BlockMarks } from '../editor/overlayMarks'
import { viewOf, type PartBlock } from './part_model'

// What a press under the ride does to a draft (ADR 0042 section 3, #1661): one press is one edit and one
// revision. The server decides every edit again; this only finds the edit and says beforehand what it would
// refuse. Pure.
//
// - Length: 30 seconds move between the part's longest block and the longest one of the part after it, so
//   the class keeps its length and every later part stays on its music (ADR 0042's boundary drag). The last
//   part has none after it: there the class itself gets shorter or longer (the `duration` edit).
// - Effort: one zone, for the blocks within two zones of the hardest. An easy break between hard blocks stays.
// - Position: standing at the last of the hardest blocks, or seated all the way.

export const LENGTH_STEP = 30
/** A block that gives time keeps this much, and so does the last part (`mowl.workout`'s cool-down). */
const BLOCK_LEFT = 30
const LAST_PART_LEFT = 60
const BLOCK_MAX = 3600
const TOP_ZONE = 7
/** How far under the hardest zone a block still counts as the effort, not as a break. */
const EFFORT_REACH = 2

export type Press =
  | { kind: 'length'; part: number; by: 1 | -1 }
  | { kind: 'effort'; part: number; by: 1 | -1 }
  | { kind: 'standing'; part: number; on: boolean }

/** Why a press cannot be made here. */
export type Off =
  | 'short' // the part, or the block that would give the time, is too short
  | 'nextShort' // the part after it has no time to give
  | 'long' // a block is at most an hour
  | 'locked'
  | 'ftp'
  | 'top'
  | 'bottom'

export type Made = { op: EditOp; off: null } | { op: null; off: Off }

const off = (reason: Off): Made => ({ op: null, off: reason })

function oneEdit(steps: EditStepOp[]): Made {
  const [first] = steps
  if (first === undefined) return off('locked') // never: every caller has a block to change
  return { op: steps.length === 1 ? first : { op: 'steps', steps }, off: null }
}

/** The longest block; of two as long, the `last` or the first. */
function longest(blocks: readonly PartBlock[], last: boolean): PartBlock | null {
  return blocks.reduce<PartBlock | null>((found, b) => (found === null || b.sec > found.sec || (last && b.sec === found.sec) ? b : found), null)
}

/** The block that takes or gives the time of a length press, and the other one; null other: the class itself. */
function ends(blocks: readonly PartBlock[], marks: readonly BlockMarks[], part: number): { own: PartBlock; other: PartBlock | null } | Off {
  const after = blocks.find((b) => b.segment > part)
  if (after === undefined) {
    // The server gives a new class length to the last free block (`workout_edit_policy.duration`).
    const free = blocks.findLast((b) => !b.ftpTest && !timingLocked(marks[b.index]?.lock ?? null))
    if (free !== undefined && free.segment === part) return { own: free, other: null }
    return blocks.some((b) => b.segment === part && b.ftpTest) ? 'ftp' : 'locked'
  }
  const own = longest(blocks.filter((b) => b.segment === part), true)
  const other = longest(blocks.filter((b) => b.segment === after.segment), false)
  if (own === null || other === null) return 'short'
  const moved = blocks.slice(own.index, other.index + 1)
  if (moved.some((b) => timingLocked(marks[b.index]?.lock ?? null))) return 'locked'
  if (moved.some((b) => b.ftpTest)) return 'ftp'
  return { own, other }
}

function lengthOp(blocks: readonly PartBlock[], marks: readonly BlockMarks[], part: number, by: 1 | -1): Made {
  const found = ends(blocks, marks, part)
  if (typeof found === 'string') return off(found)
  const { own, other } = found
  const delta = by * LENGTH_STEP
  const sum = (of: readonly PartBlock[]) => of.reduce((total, b) => total + b.sec, 0)
  const left = (b: PartBlock) => {
    const isLast = !blocks.some((x) => x.segment > b.segment)
    return isLast ? sum(blocks.filter((x) => x.segment === b.segment)) - LENGTH_STEP >= LAST_PART_LEFT : true
  }
  const gives = by === 1 ? other : own
  if (gives !== null && (gives.sec - LENGTH_STEP < BLOCK_LEFT || !left(gives))) return off(by === 1 ? 'nextShort' : 'short')
  const takes = by === 1 ? own : other
  if (takes !== null && takes.sec + LENGTH_STEP > BLOCK_MAX) return off('long')
  if (other === null) return { op: { op: 'duration', total_sec: sum(blocks) + delta }, off: null }
  // Every boundary between the two moves. The time is handed on from the side that has it, so no block in
  // between is ever too short for the next step.
  const boundaries = Array.from({ length: other.index - own.index }, (_, i) => own.index + i)
  if (by === 1) boundaries.reverse()
  return oneEdit(boundaries.map((block) => ({ op: 'drag', block, delta_sec: delta })))
}

function effortOp(blocks: readonly PartBlock[], marks: readonly BlockMarks[], part: number, by: 1 | -1): Made {
  const top = viewOf(blocks, part)?.top ?? 0
  if (by === 1 && top >= TOP_ZONE) return off('top')
  if (by === -1 && top <= 1) return off('bottom')
  const changed = blocks.filter((b) => b.segment === part && b.zone >= top - EFFORT_REACH && b.zone + by >= 1)
  if (changed.some((b) => attributesLocked(marks[b.index]?.lock ?? null))) return off('locked')
  return oneEdit(changed.map((b) => ({ op: 'set', block: b.index, field: 'zone', value: b.zone + by })))
}

function standingOp(blocks: readonly PartBlock[], marks: readonly BlockMarks[], part: number, on: boolean): Made {
  const own = blocks.filter((b) => b.segment === part)
  const top = viewOf(blocks, part)?.top ?? 0
  const peak = own.findLast((b) => b.zone === top)
  const changed = on ? (peak === undefined ? [] : [peak]) : own.filter((b) => b.standing)
  if (changed.some((b) => attributesLocked(marks[b.index]?.lock ?? null))) return off('locked')
  return oneEdit(changed.map((b) => ({ op: 'set', block: b.index, field: 'standing', value: on })))
}

/** The one edit of a press, or why there is none. */
export function editOf(blocks: readonly PartBlock[], marks: readonly BlockMarks[], press: Press): Made {
  if (press.kind === 'length') return lengthOp(blocks, marks, press.part, press.by)
  if (press.kind === 'effort') return effortOp(blocks, marks, press.part, press.by)
  return standingOp(blocks, marks, press.part, press.on)
}

function stepOn<B extends PartBlock>(blocks: readonly B[], step: EditStepOp): B[] {
  return blocks.map((b) => {
    if (step.op === 'drag') {
      const by = b.index === step.block ? step.delta_sec : b.index === step.block + 1 ? -step.delta_sec : 0
      return by === 0 ? b : { ...b, sec: b.sec + by }
    }
    return b.index === step.block && (step.field === 'zone' || step.field === 'standing') ? { ...b, [step.field]: step.value } : b
  })
}

/**
 * The blocks as they will be once `presses` are stored, for the values the controls show while they wait.
 * The server may set a boundary on the beat, a few seconds away: what it stored is read again after each one.
 */
export function expected<B extends PartBlock>(blocks: readonly B[], marks: readonly BlockMarks[], presses: readonly Press[]): B[] {
  return presses.reduce<B[]>((now, press) => {
    const { op } = editOf(now, marks, press)
    if (op === null) return now
    if (op.op === 'steps') return op.steps.reduce((b, step) => stepOn(b, step), now)
    if (op.op === 'drag' || op.op === 'set') return stepOn(now, op)
    const found = ends(now, marks, press.part)
    return typeof found === 'string' || press.kind !== 'length' ? now : now.map((b) => (b.index === found.own.index ? { ...b, sec: b.sec + press.by * LENGTH_STEP } : b))
  }, [...blocks])
}
