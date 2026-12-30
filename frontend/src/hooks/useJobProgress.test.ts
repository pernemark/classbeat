import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { decodeJob } from '../api/jobs'
import { NO_MARKS } from '../lib/songMarks_calc'
import { fakeApi } from '../test/fakeApi'
import { JOB_ID, SESSION_ROUTES, jobBody, openStream, sse } from '../test/jobFixtures'
import { foldEvent, useJobProgress, type Progress } from './useJobProgress'

const WAITING: Progress = {
  stage: null,
  toolCalls: 0,
  attempt: 0,
  retry: null,
  operation: null,
  cancelRequested: false,
  over: false,
  waitingForSlot: true,
  startedAt: null,
  stageStarts: [],
  stageTools: {},
  songs: NO_MARKS,
}

describe('foldEvent and the mix-slot wait (#572)', () => {
  it('claimed clears waitingForSlot on its own', () => {
    expect(foldEvent(WAITING, { seq: 3, kind: 'claimed', payload: { attempt: 2 } })).toMatchObject({
      waitingForSlot: false,
      attempt: 2,
    })
  })

  it('requeued sets it only for the analysis_slot reason', () => {
    const idle = { ...WAITING, waitingForSlot: false }
    expect(foldEvent(idle, { seq: 2, kind: 'requeued', payload: { reason: 'analysis_slot' } }).waitingForSlot).toBe(true)
    expect(foldEvent(idle, { seq: 2, kind: 'requeued', payload: {} }).waitingForSlot).toBe(false)
  })
})

const T0 = '2026-11-28T10:00:00.000Z'
const T1 = '2026-11-28T10:00:40.000Z'
const MS0 = Date.parse(T0)
const MS1 = Date.parse(T1)
const fold = (events: [string, Record<string, unknown>][], from: Progress = INITIAL_PROGRESS) =>
  events.reduce((p, [kind, payload], i) => foldEvent(p, { seq: i + 1, kind, payload }), from)
const INITIAL_PROGRESS: Progress = { ...WAITING, waitingForSlot: false }

describe('foldEvent and the server times of the events (#1579)', () => {
  it('keeps the time of the first claim and not of a later attempt', () => {
    const p = fold([
      ['claimed', { attempt: 1, at: T0 }],
      ['claimed', { attempt: 2, at: T1 }],
    ])
    expect(p.startedAt).toBe(MS0)
    expect(p.attempt).toBe(2)
  })

  it('records when each stage started, in order, and null for a time that is missing or not a date', () => {
    const p = fold([
      ['stage_started', { stage: 'music', at: T0 }],
      ['stage_started', { stage: 'design', at: T1 }],
      ['stage_started', { stage: 'save' }],
      ['stage_started', { stage: 'verify', at: 'not a date' }],
    ])
    expect(p.stageStarts).toEqual([
      { stage: 'music', at: MS0 },
      { stage: 'design', at: MS1 },
      { stage: 'save', at: null },
      { stage: 'verify', at: null },
    ])
    expect(p.stage).toBe('verify')
  })

  it('ignores a stage_started with no stage name', () => {
    const p = fold([['stage_started', { stage: 'music', at: T0 }], ['stage_started', { at: T1 }]])
    expect(p.stageStarts).toEqual([{ stage: 'music', at: MS0 }])
    expect(p.stage).toBe('music')
  })

  it('keeps the first start of a stage that starts again (a retry) and drops the steps recorded after it', () => {
    const p = fold([
      ['stage_started', { stage: 'music', at: T0 }],
      ['stage_started', { stage: 'design', at: T1 }],
      ['retry_scheduled', { category: 'model_unavailable' }],
      ['claimed', { attempt: 2 }],
      ['stage_started', { stage: 'music', at: '2026-11-28T10:03:00.000Z' }],
    ])
    expect(p.stageStarts).toEqual([{ stage: 'music', at: MS0 }])
    expect(p.stage).toBe('music')
    expect(p.retry).toBeNull()
  })

  it('counts the tools the current stage called by name, and starts the count again at the next stage', () => {
    const called = fold([
      ['stage_started', { stage: 'music', at: T0 }],
      ['tool_called', { tool: 'search_tracks', ok: true }],
      ['tool_called', { tool: 'search_tracks', ok: true }],
      ['tool_called', { tool: 'get_music', ok: true }],
      ['tool_called', {}],
    ])
    expect(called.stageTools).toEqual({ search_tracks: 2, get_music: 1 })
    expect(called.toolCalls).toBe(4) // the call with no tool name still counts
    const next = fold([['stage_started', { stage: 'design', at: T1 }]], called)
    expect(next.stageTools).toEqual({})
    expect(next.toolCalls).toBe(4)
  })
})

describe('foldEvent and the songs that are ready (#1665)', () => {
  it('collects them beside the rest, which a `song_timed` leaves alone', () => {
    const next = foldEvent(WAITING, { seq: 4, kind: 'song_timed', payload: { position: 2, of: 5 } })
    expect(next.songs.timed).toEqual([{ seq: 4, position: 2, of: 5 }])
    expect({ ...next, songs: WAITING.songs }).toEqual(WAITING)
  })
})

describe('foldEvent and whether the job works (#1665)', () => {
  it.each(['waiting_for_approval', 'completed', 'failed', 'cancelled', 'expired'])('%s: it does not', (kind) => {
    expect(fold([['claimed', { attempt: 1 }], [kind, {}]]).over).toBe(true)
  })

  it('works again once the wait is approved or an attempt is claimed, and another event changes nothing', () => {
    expect(fold([['waiting_for_approval', {}], ['revision_created', {}]]).over).toBe(true)
    expect(fold([['waiting_for_approval', {}], ['approved', {}]]).over).toBe(false)
    expect(fold([['claimed', { attempt: 1 }], ['stage_started', { stage: 'choose' }]]).over).toBe(false)
  })
})

describe('an older answer never takes back what is known (#1665)', () => {
  const JOB = `/api/jobs/${JOB_ID}`

  it('keeps a job that waits, until it is approved', async () => {
    fakeApi({ ...SESSION_ROUTES, [`GET ${JOB}`]: jobBody('waiting_for_approval') })
    const { result } = renderHook(() => useJobProgress(JOB_ID))
    await waitFor(() => {
      expect(result.current.job?.state).toBe('waiting_for_approval')
    })
    act(() => {
      result.current.setJob(decodeJob(jobBody('running')))
    })
    expect(result.current.job?.state).toBe('waiting_for_approval')
    act(() => {
      result.current.setJob(decodeJob(jobBody('queued', { approved_at: '2026-10-29T10:01:00Z' })))
    })
    expect(result.current.job?.state).toBe('queued')
  })

  it('keeps an accepted stop when a read from before it comes in', async () => {
    let reads = 0
    let end: (stream: Response) => void = () => undefined
    fakeApi({
      ...SESSION_ROUTES,
      [`GET ${JOB}`]: () => {
        reads += 1
        return jobBody('running', { stage: reads === 1 ? 'search' : 'choose' })
      },
      [`GET ${JOB}/events`]: () => (reads === 1 ? new Promise<Response>((resolve) => { end = resolve }) : openStream()),
    })
    const { result } = renderHook(() => useJobProgress(JOB_ID))
    await waitFor(() => {
      expect(result.current.job?.stage).toBe('search')
    })
    act(() => {
      result.current.setJob(decodeJob(jobBody('running', { stage: 'search', cancel_requested: true })))
    })
    act(() => {
      end(sse([1, 'claimed', { attempt: 1 }]))
    })
    await waitFor(() => {
      expect(result.current.job?.stage).toBe('choose')
    }, { timeout: 5000 })
    expect(result.current.job?.cancelRequested).toBe(true)
  })
})
