import { act, cleanup, renderHook, render, screen, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../api/classes'
import { ANSWER_TIMEOUT_MS, NoAnswerError } from '../api/deadline'
import { readJobEvents } from '../api/jobEvents'
import { readPlayerState } from '../api/spotifyPreview'
import type { SwedebeatMatch } from '../api/swedebeatMatch'
import { SessionProvider } from '../auth/SessionContext'
import { NextStep } from '../components/swedebeat/NextStep'
import { timing } from '../components/swedebeat/useNextStep'
import { StudioSpotifySync } from '../components/studio/StudioSpotifySync'
import { useStudioOutputs } from '../components/studio/useStudioOutputs'
import { RouterProvider } from '../router/Router'
import { fakeApi, json, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, REVISION_ID, jobBody, openStream } from '../test/jobFixtures'
import { firstThen, never, pass } from '../test/openApp'
import { useHandoff } from './useHandoff'
import { useJobProgress } from './useJobProgress'

// Reads that repeat (#1649): one slow answer says nothing, none are stacked, and a stream that goes
// silent is dropped.

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the job page poll', () => {
  const path = `/api/jobs/${JOB_ID}`

  it('says at once that the first read got no answer', async () => {
    fakeApi({ [`GET ${path}`]: never })
    const { result } = renderHook(() => useJobProgress(JOB_ID))
    await pass(ANSWER_TIMEOUT_MS)
    expect(result.current.problem).toBe('failed')
  })

  it('says nothing for one slow read of a job it shows, and speaks at the second', async () => {
    let reads = 0
    fakeApi({
      [`GET ${path}`]: () => {
        reads += 1
        return reads === 1 ? jobBody('running') : new Promise(() => undefined)
      },
      [`GET ${path}/events`]: () => reason(500, 'internal'),
    })
    const { result } = renderHook(() => useJobProgress(JOB_ID))
    await pass(1000) // the stream failed: the job is read again after the wait
    await pass(ANSWER_TIMEOUT_MS + 2000)
    expect(reads).toBeGreaterThanOrEqual(2)
    expect(result.current.problem).toBeNull()
    await pass(2 * ANSWER_TIMEOUT_MS)
    expect(result.current.problem).toBe('failed')
    expect(result.current.job?.state).toBe('running')
  })

  it('drops a stream that goes silent and reads the job again', async () => {
    const api = fakeApi({ [`GET ${path}`]: jobBody('running'), [`GET ${path}/events`]: openStream })
    renderHook(() => useJobProgress(JOB_ID))
    await pass(ANSWER_TIMEOUT_MS - 1000)
    expect(api.to('GET', path)).toHaveLength(1)
    await pass(5000)
    expect(api.to('GET', path).length).toBeGreaterThan(1)
  })
})

describe('the event stream', () => {
  it.each([
    { name: 'no answer', answer: never },
    { name: 'silence after the answer', answer: openStream },
  ])('ends with NoAnswerError on $name', async ({ answer }) => {
    fakeApi({ [`GET /api/jobs/${JOB_ID}/events`]: answer })
    const ended = expect(
      readJobEvents(JOB_ID, 0, new AbortController().signal, () => undefined),
    ).rejects.toBeInstanceOf(NoAnswerError)
    await pass(ANSWER_TIMEOUT_MS)
    await ended
  })
})

describe('the studio outputs poll', () => {
  const path = `/api/classes/${CLASS_ID}/outputs`

  it('never has a second read open, and says at the deadline that the first got no answer', async () => {
    const api = fakeApi({ [`GET ${path}`]: never })
    const { result } = renderHook(() => useStudioOutputs(CLASS_ID, true, true))
    await pass(ANSWER_TIMEOUT_MS - 1000)
    expect(api.to('GET', path)).toHaveLength(1)
    await pass(1000)
    expect(result.current.load.status).toBe('failed')
    await pass(5000)
    expect(api.to('GET', path)).toHaveLength(2)
  })
})

describe('the poll of a sync to Spotify', () => {
  const path = `/api/classes/${CLASS_ID}/spotify-sync/${REVISION_ID}`
  const at = (state: string) => ({ working_copy: { state, detail: null }, final: null })
  const show = () => render(<StudioSpotifySync classId={CLASS_ID} revisionId={REVISION_ID} target="working_copy" />, { wrapper: SessionProvider })

  it('reads every 3 s while the sync runs, and stops when it is done', async () => {
    let state = 'pending'
    const api = fakeApi({ [`GET ${path}`]: () => at(state) })
    show()
    await pass(0)
    for (let reads = 1; reads <= 4; reads++) {
      expect(api.to('GET', path)).toHaveLength(reads)
      await pass(3000)
    }
    state = 'synced'
    await pass(3000)
    const settled = api.to('GET', path).length
    await pass(60_000)
    expect(api.to('GET', path)).toHaveLength(settled)
  })

  it('hears an answer that takes longer than the time between reads', async () => {
    const slow: Handler = () => new Promise((resolve) => { setTimeout(() => { resolve(json(at('synced'))) }, 10_000) })
    const api = fakeApi({ [`GET ${path}`]: firstThen(at('pending'), slow) })
    show()
    await pass(0)
    await pass(3000)
    await pass(9000)
    expect(api.to('GET', path)).toHaveLength(2)
    expect(screen.getByText('updating')).toBeInTheDocument()
    await pass(1000)
    expect(screen.getByText('up to date')).toBeInTheDocument()
  })

  it.each([
    { what: 'refused', answer: (() => reason(500, 'internal')), wait: 0 },
    { what: 'unanswered', answer: never, wait: ANSWER_TIMEOUT_MS },
  ])('keeps what it shows through a read that is $what, and reads again', async ({ answer, wait }) => {
    const api = fakeApi({ [`GET ${path}`]: firstThen(at('pending'), firstThen(answer, at('synced'))) })
    show()
    await pass(0)
    await pass(3000)
    await pass(wait)
    expect(screen.getByText('updating')).toBeInTheDocument()
    expect(screen.queryByTestId('read-failed')).toBeNull()
    await pass(3000)
    expect(api.to('GET', path)).toHaveLength(3)
    expect(screen.getByText('up to date')).toBeInTheDocument()
  })
})

describe('the Swedebeat verify poll', () => {
  const step = `/api/classes/${CLASS_ID}/swedebeat-handoff`
  const HANDOFF = {
    state: 'open', verdict: null, mix_id: null, candidates: [], missing_positions: [], analysed_sec: null,
    expected_low_sec: null, expected_high_sec: null, expires_at: '2030-01-01T00:00:00Z', checked_at: null,
  }

  async function checking(jobRead: () => unknown) {
    const api = fakeApi({
      'GET /api/connections': { connections: [], swedebeat: { enabled: true, available: true, uses_swedebeat: true } },
      [`GET ${step}`]: HANDOFF,
      [`POST /api/classes/${CLASS_ID}/swedebeat-handoff/check`]: () => json({ handoff: null, job_id: JOB_ID }, 201),
      [`GET /api/jobs/${JOB_ID}`]: jobRead,
    })
    render(
      <RouterProvider initialLocation={{ pathname: '/en', search: '' }}>
        <NextStep
          summary={{ id: CLASS_ID, playlist: null, openJob: null } as unknown as ClassSummary}
          match={{ songs: [], swedebeatSec: 600 } as unknown as SwedebeatMatch}
          onReload={() => undefined}
        />
      </RouterProvider>,
      { wrapper: SessionProvider },
    )
    await pass(0)
    fireEvent.click(screen.getByRole('button', { name: 'I made it' }))
    await pass(timing.pollMs)
    return api
  }

  it('waits through one unanswered read of the job, not two', async () => {
    const api = await checking(() => new Promise(() => undefined))
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.queryByRole('alert')).toBeNull()
    await pass(ANSWER_TIMEOUT_MS + timing.pollMs)
    // The check was accepted: only the read after it brought nothing, and that is what is said.
    expect(screen.getByText('Your request went through, but the page could not be updated.')).toBeInTheDocument()
    expect(screen.queryByText('We stopped waiting for the server. It is safe to try again.')).toBeNull()
    expect(api.to('GET', `/api/jobs/${JOB_ID}`)).toHaveLength(2)
  })
})

describe('the Spotify preview state read', () => {
  it('counts no answer as a lost connection', async () => {
    fakeApi({ [`GET /api/classes/${CLASS_ID}/preview/spotify/state`]: never })
    const answer = readPlayerState(CLASS_ID)
    await pass(70_000)
    await expect(answer).resolves.toEqual({ ok: false, failure: { reason: 'network', status: 0, retryAfterS: null } })
  })
})

describe('the poll while the request is being read', () => {
  it('waits through one unanswered read, not two', async () => {
    let reads = 0
    fakeApi({
      [`GET /api/classes/${CLASS_ID}/interpretation`]: () => {
        reads += 1
        return reads === 1 ? reason(409, 'not_ready') : new Promise(() => undefined)
      },
    })
    const summary = { id: CLASS_ID, currentRevisionId: null, openJob: { kind: 'interpret_request' } } as unknown as ClassSummary
    const reload = () => undefined
    const { result } = renderHook(() => useHandoff(summary, reload))
    await pass(2000 + ANSWER_TIMEOUT_MS)
    expect(result.current.phase).toBe('reading')
    await pass(2000 + ANSWER_TIMEOUT_MS)
    expect(result.current.phase).toBe('error')
  })
})

describe('the studio outputs of a class with no open job', () => {
  const path = `/api/classes/${CLASS_ID}/outputs`
  const view = (state: string) => ({
    enabled_outputs: ['spotify_playlist'],
    outputs: [{ revision_id: 'r1', output: 'spotify_playlist', attempt: 1, state, actions: [] }],
  })

  it('are read once: no timer runs', async () => {
    const api = fakeApi({ [`GET ${path}`]: view('done') })
    renderHook(() => useStudioOutputs(CLASS_ID, true, false))
    await pass(60_000)
    expect(api.to('GET', path)).toHaveLength(1)
  })

  it('a poll that started before an action answer is not shown over it', async () => {
    let answer!: (value: unknown) => void
    let reads = 0
    fakeApi({
      [`GET ${path}`]: () => {
        reads += 1
        return reads === 1 ? view('failed') : new Promise((resolve) => (answer = resolve))
      },
    })
    const { result } = renderHook(() => useStudioOutputs(CLASS_ID, true, true))
    await pass(5000)
    const shown = () => (result.current.load.status === 'done' ? result.current.load.view?.outputs[0] : undefined)
    act(() => {
      result.current.replace({ ...shown()!, state: 'running' })
    })
    await act(async () => {
      answer(view('failed'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(shown()?.state).toBe('running')
  })
})
