import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { decodeJob, type Job } from '../api/jobs'
import { SessionProvider } from '../auth/SessionContext'
import { fakeApi } from '../test/fakeApi'
import { JOB_ID, SESSION_ROUTES, jobBody } from '../test/jobFixtures'
import { useStopJob } from './useStopJob'

const RUNNING = decodeJob(jobBody('running'))
const FREE = { cancelRequested: false, over: false }
const LOST = () => Promise.reject(new TypeError('Failed to fetch'))

function stopped(read: () => unknown) {
  fakeApi({ ...SESSION_ROUTES, [`GET /api/jobs/${JOB_ID}`]: read, [`POST /api/jobs/${JOB_ID}/cancel`]: LOST })
  const hook = renderHook((p: { job: Job; progress: typeof FREE }) => useStopJob({ ...p, onJob: () => undefined }), {
    wrapper: SessionProvider,
    initialProps: { job: RUNNING, progress: FREE },
  })
  act(() => {
    hook.result.current.press()
  })
  return hook
}

const KNOWN: [string, { job: Job; progress: typeof FREE }][] = [
  ['the job says so', { job: { ...RUNNING, cancelRequested: true }, progress: FREE }],
  ['an event says so', { job: RUNNING, progress: { ...FREE, cancelRequested: true } }],
  ['the job is over', { job: RUNNING, progress: { ...FREE, over: true } }],
]

describe('what a lost stop left open is taken back once the stop is known (#1665)', () => {
  it.each(KNOWN)('the work is not said to go on: %s', async (_name, known) => {
    const { result, rerender } = stopped(() => jobBody('running'))
    await waitFor(() => {
      expect(result.current.write).toMatchObject({ unknown: true, verdict: 'not' })
    })
    expect(result.current.off).toBe(false)
    rerender(known)
    expect(result.current).toMatchObject({ off: true, write: { unknown: false } })
  })

  it.each(KNOWN)('and no check is asked for: %s', async (_name, known) => {
    const { result, rerender } = stopped(LOST)
    await waitFor(() => {
      expect(result.current.write).toMatchObject({ unknown: true, verdict: 'unread' })
    })
    // Nothing more is sent before the job has been read.
    expect(result.current.off).toBe(true)
    rerender(known)
    expect(result.current).toMatchObject({ off: true, write: { unknown: false } })
  })
})
