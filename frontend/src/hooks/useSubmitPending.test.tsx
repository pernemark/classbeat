import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CLASS_PATH } from '../test/classFixtures'
import { SIGNED_IN, fakeApi, json, reason } from '../test/fakeApi'
import { CLASS_ID } from '../test/jobFixtures'
import { useSubmitPending } from './useSubmitPending'

const PENDING = `${CLASS_PATH}/pending-messages`
const ID = 'd1111111-1111-4111-8111-111111111111'
const ID2 = 'd2222222-2222-4222-8222-222222222222'
const message = (id: string, status: string) => ({
  message_id: id,
  body: 'Longer warm-up',
  status,
  reason: null,
  job_id: null,
  created_at: '2026-11-28T10:00:00Z',
})
const SUBMIT = (id: string) => `POST ${PENDING}/${id}/submit`
const submits = (api: ReturnType<typeof fakeApi>) => api.calls.filter((c) => c.method === 'POST')
const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
// The pending-message API needs `composer_flow`; the hook reads the flag first (the e2e stack has it off).
const FLAG = (on: boolean) => ({ 'GET /api/connections': { connections: [], composer_flow: on } })
const ON = FLAG(true)

describe('useSubmitPending', () => {
  it('submits the waiting change once the class has a version and no running job, then tells the page', async () => {
    const api = fakeApi({ ...ON, [`GET ${PENDING}`]: { messages: [message(ID, 'pending')] }, [SUBMIT(ID)]: message(ID, 'submitted') })
    const done = vi.fn()
    renderHook(() => {
      useSubmitPending(CLASS_ID, true, true, done)
    })
    await waitFor(() => {
      expect(done).toHaveBeenCalledTimes(1)
    })
    expect(submits(api).map((c) => c.path)).toEqual([`${PENDING}/${ID}/submit`])
  })

  it.each([
    ['no version yet', false, true],
    ['a job running', true, false],
  ])('submits nothing and reads nothing with %s', async (_why, hasVersion, idle) => {
    const api = fakeApi({})
    renderHook(() => {
      useSubmitPending(CLASS_ID, hasVersion, idle, vi.fn())
    })
    await settle()
    expect(api.calls).toHaveLength(0)
  })

  it('submits nothing when no message is pending (submitted and failed ones are left alone)', async () => {
    const api = fakeApi({ ...ON, [`GET ${PENDING}`]: { messages: [message(ID, 'submitted'), message(ID2, 'failed')] } })
    const done = vi.fn()
    renderHook(() => {
      useSubmitPending(CLASS_ID, true, true, done)
    })
    await waitFor(() => {
      expect(api.to('GET', PENDING)).toHaveLength(1)
    })
    await settle()
    expect(submits(api)).toHaveLength(0)
    expect(done).not.toHaveBeenCalled()
  })

  it('starts when the job ends and the version appears, not before', async () => {
    const api = fakeApi({ ...ON, [`GET ${PENDING}`]: { messages: [message(ID, 'pending')] }, [SUBMIT(ID)]: message(ID, 'submitted') })
    const { rerender } = renderHook(
      ({ hasVersion, idle }) => {
        useSubmitPending(CLASS_ID, hasVersion, idle, vi.fn())
      },
      { initialProps: { hasVersion: false, idle: false } },
    )
    await settle()
    expect(api.calls).toHaveLength(0)
    rerender({ hasVersion: true, idle: true })
    await waitFor(() => {
      expect(submits(api)).toHaveLength(1)
    })
  })

  it('tries a refused message id once from the page, and tells the page', async () => {
    const api = fakeApi({
      ...ON,
      [`GET ${PENDING}`]: () => json({ messages: [message(ID, 'pending')] }),
      [SUBMIT(ID)]: () => reason(409, 'not_changeable'),
    })
    const done = vi.fn()
    const { rerender } = renderHook(
      ({ idle }) => {
        useSubmitPending(CLASS_ID, true, idle, done)
      },
      { initialProps: { idle: true } },
    )
    await waitFor(() => {
      expect(done).toHaveBeenCalledTimes(1)
    })
    rerender({ idle: false })
    rerender({ idle: true }) // the list still says pending: the same id is not sent again
    await waitFor(() => {
      expect(api.to('GET', PENDING)).toHaveLength(2)
    })
    await settle()
    expect(submits(api)).toHaveLength(1)
  })

  it('leaves the message pending when the list cannot be read', async () => {
    const api = fakeApi({ ...ON, [`GET ${PENDING}`]: () => reason(503, 'unavailable') })
    const done = vi.fn()
    renderHook(() => {
      useSubmitPending(CLASS_ID, true, true, done)
    })
    await waitFor(() => {
      expect(api.to('GET', PENDING)).toHaveLength(1)
    })
    await settle()
    expect(submits(api)).toHaveLength(0)
    expect(done).not.toHaveBeenCalled()
  })

  // #1581 review: the running class page logged a 409 `feature_off` because the pending list was read
  // with `composer_flow` off. Only a flag known to be on lets the hook read or submit anything.
  it.each([
    ['off', FLAG(false)],
    ['still loading', { 'GET /api/connections': () => new Promise(() => undefined) }],
    ['unreadable', { 'GET /api/connections': () => reason(503, 'unavailable') }],
  ])('reads and submits nothing while the composer flag is %s', async (_why, flag) => {
    const api = fakeApi({ ...flag, [`GET ${PENDING}`]: { messages: [message(ID, 'pending')] }, [SUBMIT(ID)]: message(ID, 'submitted') })
    const done = vi.fn()
    renderHook(() => {
      useSubmitPending(CLASS_ID, true, true, done)
    })
    await waitFor(() => {
      expect(api.to('GET', '/api/connections')).toHaveLength(1)
    })
    await settle()
    expect(api.calls.filter((c) => c.path.startsWith(PENDING))).toHaveLength(0)
    expect(done).not.toHaveBeenCalled()
  })

  // #1652: nothing else sends the change again while the page stays open.
  const hook = (submit: () => unknown, list = () => [message(ID, 'pending')]) => {
    const api = fakeApi({ ...ON, 'GET /api/auth/session': SIGNED_IN, [`GET ${PENDING}`]: () => json({ messages: list() }), [SUBMIT(ID)]: submit })
    const done = vi.fn()
    const view = renderHook(({ idle }) => useSubmitPending(CLASS_ID, true, idle, done), { initialProps: { idle: true } })
    const sent = async (times: number) => {
      await waitFor(() => {
        expect(submits(api)).toHaveLength(times)
      })
      await act(settle)
    }
    return { ...view, api, done, sent }
  }
  const broken = () => Promise.reject(new TypeError('Failed to fetch'))

  it('says that a change got no answer, reads the class, and sends the same again when asked', async () => {
    const { result, done, sent } = hook(broken)
    await sent(1)
    expect(result.current).toMatchObject({ unanswered: true, failure: null, reading: false })
    expect(done).toHaveBeenCalledTimes(1)
    act(() => {
      result.current.retry()
    })
    expect(result.current.reading).toBe(true)
    await sent(2)
    expect(result.current).toMatchObject({ unanswered: true, reading: false })
  })

  it('sends nothing again when the change had arrived, and has the page show it', async () => {
    let status = 'pending'
    const { result, done, sent } = hook(broken, () => [message(ID, status)])
    await sent(1)
    status = 'submitted'
    act(() => {
      result.current.retry()
    })
    await sent(1)
    expect(result.current).toMatchObject({ unanswered: false, reading: false })
    expect(done).toHaveBeenCalledTimes(2)
  })

  it('offers it again, with why, when the server was too busy to take it', async () => {
    const { result, sent } = hook(() => reason(503, 'busy'))
    await sent(1)
    expect(result.current.unanswered).toBe(false)
    expect(result.current.failure).not.toBeNull()
    expect(result.current.message).toBe('The server is busy. Try again in a few seconds.')
    act(() => {
      result.current.retry()
    })
    await sent(2)
  })

  it('sends a change refused as busy once that job has ended, or when asked', async () => {
    const { result, rerender, done, sent } = hook(() => reason(409, 'class_busy'))
    await sent(1)
    expect(done).toHaveBeenCalledTimes(1)
    expect(result.current).toMatchObject({ failure: 'failed', unanswered: false })
    expect(result.current.message).not.toBeNull()
    act(() => {
      result.current.retry()
    })
    await sent(2)
    rerender({ idle: false })
    expect(result.current.failure).toBeNull()
    rerender({ idle: true })
    await sent(3)
  })

  it('says nothing more of it once a job runs', async () => {
    const { result, rerender, sent } = hook(broken)
    await sent(1)
    rerender({ idle: false })
    expect(result.current).toMatchObject({ unanswered: false, failure: null, reading: false })
  })
})
