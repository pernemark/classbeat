import { describe, expect, it } from 'vitest'
import type { LockScope } from '../../api/classEdits'
import type { BlockMarks } from '../editor/overlayMarks'
import { viewOf, type PartBlock } from './part_model'
import { editOf, expected, type Press } from './partEdit_policy'

/** `[part, seconds, zone]`, and what else is special about the block. */
type Row = [number, number, number, Partial<PartBlock>?]
const make = (rows: Row[]): PartBlock[] => rows.map(([segment, sec, zone, more], index) => ({ index, segment, sec, zone, standing: false, ftpTest: false, ...more }))
const RIDE = make([
  [0, 300, 2],
  [1, 240, 4],
  [1, 90, 5],
  [1, 60, 6, { standing: true }],
  [2, 60, 1],
  [2, 90, 1],
  [3, 120, 1],
])
const marks = (locks: Record<number, LockScope> = {}, of = RIDE): BlockMarks[] => of.map((b) => ({ lock: locks[b.index] ?? null, overrides: {}, anchors: {} }))
const drag = (block: number, delta_sec: number) => ({ op: 'drag', block, delta_sec })
const zone = (block: number, value: number) => ({ op: 'set', block, field: 'zone', value })
const length = (part: number, by: 1 | -1): Press => ({ kind: 'length', part, by })
const effort = (part: number, by: 1 | -1): Press => ({ kind: 'effort', part, by })

describe('one press is one edit of the class', () => {
  it.each<[string, Press, unknown]>([
    ['longer: the next part’s longest block gives, handed on from there', length(1, 1), { op: 'steps', steps: [drag(4, 30), drag(3, 30), drag(2, 30), drag(1, 30)] }],
    ['shorter: the other way round', length(1, -1), { op: 'steps', steps: [drag(1, -30), drag(2, -30), drag(3, -30), drag(4, -30)] }],
    ['longer with one boundary between: a plain drag', length(0, 1), drag(0, 30)],
    ['the last part has none after it: the class itself', length(3, 1), { op: 'duration', total_sec: 990 }],
    ['and shorter', length(3, -1), { op: 'duration', total_sec: 930 }],
    ['harder: every block of the effort', effort(1, 1), { op: 'steps', steps: [zone(1, 5), zone(2, 6), zone(3, 7)] }],
    ['easier', effort(1, -1), { op: 'steps', steps: [zone(1, 3), zone(2, 4), zone(3, 5)] }],
    ['a part of one block: a plain set', effort(0, 1), zone(0, 3)],
    ['seated: every block that stands', { kind: 'standing', part: 1, on: false }, { op: 'set', block: 3, field: 'standing', value: false }],
    ['standing: the last of the hardest', { kind: 'standing', part: 2, on: true }, { op: 'set', block: 5, field: 'standing', value: true }],
  ])('%s', (_, press, op) => {
    expect(editOf(RIDE, marks(), press)).toEqual({ op, off: null })
  })

  it('leaves an easy break between hard blocks alone', () => {
    const sprints = make([[0, 40, 6], [0, 60, 2], [0, 40, 5], [1, 120, 1]])
    expect(editOf(sprints, marks({}, sprints), effort(0, -1)).op).toEqual({ op: 'steps', steps: [zone(0, 5), zone(2, 4)] })
  })

  it('a press and its opposite give every part its values back', () => {
    const views = (blocks: readonly PartBlock[]) => [0, 1, 2, 3].map((part) => viewOf(blocks, part))
    for (const press of [length(1, 1), length(0, -1), effort(1, -1)] as Extract<Press, { by: unknown }>[]) {
      expect(views(expected(RIDE, marks(), [press, { ...press, by: -press.by as 1 | -1 }])), JSON.stringify(press)).toEqual(views(RIDE))
    }
  })

  const FTP = make([[0, 300, 2], [0, 1200, 4, { ftpTest: true }], [1, 300, 1], [2, 120, 1]])
  it.each<[string, PartBlock[], Record<number, LockScope>, Press, string]>([
    ['the interval would be under 30 seconds', make([[0, 50, 6], [1, 300, 1]]), {}, length(0, -1), 'short'],
    ['the next part has no time', make([[0, 300, 2], [1, 40, 1], [1, 40, 1], [2, 300, 1]]), {}, length(0, 1), 'nextShort'],
    ['the cool-down keeps a minute', make([[0, 300, 2], [1, 80, 1]]), {}, length(0, 1), 'nextShort'],
    ['nor does it go under it by itself', make([[0, 300, 2], [1, 80, 1]]), {}, length(1, -1), 'short'],
    ['an interval is at most an hour', make([[0, 3580, 2], [1, 300, 1]]), {}, length(0, 1), 'long'],
    ['a locked block on the way', RIDE, { 3: 'timing' }, length(1, 1), 'locked'],
    ['the block that gives is locked', RIDE, { 5: 'all' }, length(1, 1), 'locked'],
    ['a locked last block', RIDE, { 6: 'timing' }, length(3, 1), 'locked'],
    ['an FTP test in the part', FTP, {}, length(0, 1), 'ftp'],
    ['an FTP test that ends the class', make([[0, 300, 2], [1, 300, 1, { ftpTest: true }]]), {}, length(1, 1), 'ftp'],
    ['the hardest zone', make([[0, 60, 7], [1, 90, 1]]), {}, effort(0, 1), 'top'],
    ['the easiest zone', RIDE, {}, effort(2, -1), 'bottom'],
    ['locked settings', RIDE, { 2: 'attributes' }, effort(1, 1), 'locked'],
    ['a locked position', RIDE, { 3: 'all' }, { kind: 'standing', part: 1, on: false }, 'locked'],
  ])('off: %s', (_, blocks, locks, press, off) => {
    expect(editOf(blocks, marks(locks, blocks), press)).toEqual({ op: null, off })
  })

  it('a lock of the other kind, or outside the change, is no reason', () => {
    expect(editOf(RIDE, marks({ 2: 'attributes', 0: 'all', 6: 'all' }), length(1, 1)).off).toBeNull()
    expect(editOf(RIDE, marks({ 2: 'timing' }), effort(1, 1)).off).toBeNull()
  })
})

describe('what the presses that wait will make of the class', () => {
  it('counts every one, and keeps the class’s length but for the last part', () => {
    const now = expected(RIDE, marks(), [length(1, 1), length(1, 1), effort(1, -1), { kind: 'standing', part: 1, on: false }])
    expect(viewOf(now, 1)).toEqual({ sec: 450, top: 5, standing: false })
    expect(viewOf(now, 2)?.sec).toBe(90)
    expect(now.reduce((sum, b) => sum + b.sec, 0)).toBe(960)
    expect(viewOf(expected(RIDE, marks(), [length(3, 1)]), 3)?.sec).toBe(150)
  })

  it('makes nothing of one that is off', () => {
    expect(expected(RIDE, marks(), [effort(2, -1)])).toEqual(RIDE)
  })
})
