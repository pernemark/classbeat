import { describe, expect, it } from 'vitest'
import { FALL, FALL_MS, foldMarks, landing, NO_MARKS, readySongs, type SongMarks } from './songMarks_calc'

type Event = [seq: number, kind: string, payload?: Record<string, unknown>]

const claimed = (seq: number): Event => [seq, 'claimed', { attempt: 1 }]
const stage = (seq: number, name = 'choose'): Event => [seq, 'stage_started', { stage: name }]
const timed = (seq: number, position: unknown, of: unknown = 4): Event => [seq, 'song_timed', { position, of }]

const fold = (events: readonly Event[]): SongMarks =>
  events.reduce((marks, [seq, kind, payload]) => foldMarks(marks, { seq, kind, payload: payload ?? {} }), NO_MARKS)

const RUN = [claimed(1), stage(2), timed(3, 2), timed(4, 1), timed(5, 4)]

describe('which songs are ready', () => {
  it.each<[string, Event[], { positions: number[]; of: number | null; counted: boolean; restarted: boolean }]>([
    ['a job that told of no song', [claimed(1), stage(2)], { positions: [], of: null, counted: false, restarted: false }],
    ['each place once, in order', RUN, { positions: [1, 2, 4], of: 4, counted: true, restarted: false }],
    ['the same events again', [...RUN, ...RUN], { positions: [1, 2, 4], of: 4, counted: true, restarted: false }],
    ['the same events backwards', [...RUN].reverse(), { positions: [1, 2, 4], of: 4, counted: true, restarted: false }],
    ['one place told twice', [...RUN, timed(6, 4)], { positions: [1, 2, 4], of: 4, counted: true, restarted: false }],
    [
      'a second attempt counts from the start and says so',
      [...RUN, claimed(6), stage(7, 'pool_search')],
      { positions: [], of: null, counted: false, restarted: true },
    ],
    [
      'and goes on saying so while fewer are ready than before',
      [...RUN, claimed(6), stage(7), timed(8, 1), timed(9, 2)],
      { positions: [1, 2], of: 4, counted: true, restarted: true },
    ],
    [
      'until as many are ready again',
      [...RUN, claimed(6), timed(8, 1), timed(9, 2), timed(10, 3)],
      { positions: [1, 2, 3], of: 4, counted: true, restarted: false },
    ],
    ['an old claim after a newer one', [...RUN, claimed(6), claimed(1)], { positions: [], of: null, counted: false, restarted: true }],
    [
      'songs still untimed when the stage ends: no line, the marks stay',
      [...RUN, stage(6, 'design')],
      { positions: [1, 2, 4], of: 4, counted: false, restarted: false },
    ],
    [
      'all ready: the line stays',
      [...RUN, timed(6, 3), stage(7, 'design')],
      { positions: [1, 2, 3, 4], of: 4, counted: true, restarted: false },
    ],
    [
      'a search for another song, then one more ready',
      [...RUN, stage(6, 'pool_search'), stage(7), timed(8, 3)],
      { positions: [1, 2, 3, 4], of: 4, counted: true, restarted: false },
    ],
  ])('%s', (_name, events, expected) => {
    expect(readySongs(fold(events))).toMatchObject(expected)
  })

  it.each([
    ['a place of 0', timed(2, 0)],
    ['a place past the end', timed(2, 5)],
    ['a place that is not whole', timed(2, 1.5)],
    ['a place as text', timed(2, '1')],
    ['no length', timed(2, 1, null)],
    ['an absurd length', timed(2, 1, 100_000)],
  ])('ignores %s', (_name, event) => {
    expect(readySongs(fold([claimed(1), event]))).toMatchObject({ positions: [], of: null })
  })
})

describe('the slots a note falls into', () => {
  it.each<[string, number[], number[], number[]]>([
    ['the first song', [], [3], [3]],
    ['one new song', [1], [1, 3], [3]],
    ['several that arrive together, in order', [1], [1, 2, 3, 4], [2, 3, 4]],
    ['a replay or the kept songs are simply full', [], [1, 2, 3], []],
    ['nothing new', [1, 2], [1, 2], []],
    ['a count that started again', [1, 2, 3], [], []],
  ])('%s', (_name, before, now, falls) => {
    expect(landing(before, now)).toEqual(falls)
  })

  it('falls into its place, within 300 ms', () => {
    expect(FALL.at(-1)).toEqual({ translate: '0 0', opacity: 1 })
    expect(FALL_MS).toBeLessThanOrEqual(300)
  })
})

describe('the room of the row', () => {
  it('is kept when the work starts again, and follows the newest list', () => {
    expect(readySongs(fold([claimed(1), stage(2)])).room).toBeNull()
    expect(readySongs(fold([...RUN, claimed(6)]))).toMatchObject({ of: null, room: 4 })
    expect(readySongs(fold([...RUN, claimed(6), timed(7, 1, 6)]))).toMatchObject({ of: 6, room: 6 })
  })
})
