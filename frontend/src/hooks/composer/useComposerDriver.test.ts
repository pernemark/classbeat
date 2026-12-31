import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../../api/classes'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import type { PendingMessage } from '../../api/pendingMessages'
import { SIGNED_IN, fakeApi, reason } from '../../test/fakeApi'
import { BUSY_WAIT_MS, useComposerDriver } from './useComposerDriver'

// A late answer of one run says nothing about a newer one, or about the state after it (#1652).

const FILL = '/api/classes/c1/fill-songs'
const summary = (openJob: object | null = null, currentRevisionId = 'r1') =>
  ({ id: 'c1', currentRevisionId, openJob, composer: { fill: null, savePending: null } }) as unknown as ClassSummary
const wait = (ms = 10) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

/** A driver whose fills the test answers by hand. */
async function drive() {
  const fills: { reject: (error: Error) => void }[] = []
  const api = fakeApi({
    'GET /api/auth/session': SIGNED_IN,
    [`POST ${FILL}`]: () => new Promise((_resolve, reject) => fills.push({ reject })),
  })
  const reload = vi.fn()
  const view = renderHook(
    (props: { summary: ClassSummary }) =>
      useComposerDriver({ ...props, currentOrigin: 'sketch', messages: [], music: 'ready', reload, refreshMessages: () => undefined }),
    { initialProps: { summary: summary() } },
  )
  await wait()
  const breakOff = async (nth: number) => {
    fills[nth]!.reject(new TypeError('Failed to fetch'))
    await wait()
  }
  return { ...view, reload, breakOff, sent: () => api.to('POST', FILL).length }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('a run with no answer', () => {
  it('says nothing about the one that was sent after it', async () => {
    const { result, breakOff, sent } = await drive()
    await wait(ANSWER_TIMEOUT_MS)
    expect(result.current.unanswered).toMatchObject({ kind: 'fill', sending: false })
    act(() => { result.current.unanswered!.onRetry() })
    await wait()
    expect(sent()).toBe(2)
    await breakOff(0)
    expect(result.current.unanswered).toMatchObject({ sending: true }) // the second is still on its way
    await breakOff(1)
    expect(result.current.unanswered).toMatchObject({ sending: false })
  })

  it('says nothing once the class has gone on without it', async () => {
    const { result, rerender, reload, breakOff } = await drive()
    rerender({ summary: summary({ id: 'j1', state: 'running' }) })
    await breakOff(0)
    expect(reload).not.toHaveBeenCalled()
    rerender({ summary: summary() })
    await wait()
    expect(result.current.unanswered).toBeNull() // the step runs anew, and that one is not late yet
  })
})

// The server lets a user read classes and jobs 120 times a minute. A page that read its class at every refusal
// used that up while the instructor shaped the class, and the read after the approval, which starts the save, was refused.
describe('a run refused because a job is at work', () => {
  const refused = async () => {
    const api = fakeApi({ 'GET /api/auth/session': SIGNED_IN, [`POST ${FILL}`]: () => reason(409, 'class_busy') })
    const reload = vi.fn()
    const refreshMessages = vi.fn()
    const view = renderHook(
      (props: { summary: ClassSummary }) =>
        useComposerDriver({ ...props, currentOrigin: 'sketch', messages: [], music: 'ready', reload, refreshMessages }),
      { initialProps: { summary: summary() } },
    )
    await wait()
    return { ...view, reload, refreshMessages, sent: () => api.to('POST', FILL).length }
  }

  it('reads nothing for a class that goes on by itself', async () => {
    const { rerender, reload, refreshMessages, sent } = await refused()
    for (const revision of ['r2', 'r3', 'r4']) {
      rerender({ summary: summary({ id: 'j1', state: 'running' }) })
      await wait()
      rerender({ summary: summary(null, revision) })
      await wait()
    }
    rerender({ summary: summary({ id: 'j1', state: 'running' }, 'r4') })
    await wait(BUSY_WAIT_MS)
    expect(sent()).toBe(4) // once per version, as the class changed
    expect(reload).not.toHaveBeenCalled()
    expect(refreshMessages).not.toHaveBeenCalled()
  })

  it('reads the class once, a moment later, when nothing else happens', async () => {
    const { rerender, reload, sent } = await refused()
    rerender({ summary: summary() }) // a read of its own is no reason to ask again at once
    await wait(BUSY_WAIT_MS - 100)
    expect(reload).not.toHaveBeenCalled()
    expect(sent()).toBe(1)
    await wait(100)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reads nothing once the page is gone', async () => {
    const { unmount, reload } = await refused()
    unmount()
    await wait(BUSY_WAIT_MS)
    expect(reload).not.toHaveBeenCalled()
  })
})

// The owner-lock timeout of a submit answers 503 busy: nothing changed, the message stays pending (#1688).
describe('a submit refused as busy by the server', () => {
  const SUBMIT = 'POST /api/classes/c1/pending-messages/m1/submit'
  const message = { messageId: 'm1', body: 'Longer warm-up', status: 'pending', reason: null, jobId: null, createdAt: '2026-11-28T10:00:00Z' }

  it('says so and sends the same message again when asked', async () => {
    const api = fakeApi({ 'GET /api/auth/session': SIGNED_IN, [SUBMIT]: () => reason(503, 'busy') })
    const messages = [message] as unknown as PendingMessage[]
    const view = renderHook(() =>
      useComposerDriver({ summary: summary(), currentOrigin: 'sketch', messages, music: 'ready', reload: () => undefined, refreshMessages: () => undefined }),
    )
    await wait()
    expect(view.result.current.unread).toMatchObject({ reading: false, message: 'The server is busy. Try again in a few seconds.' })
    expect(view.result.current.error).toBeNull()
    act(() => { view.result.current.unread!.onRetry() })
    await wait()
    expect(api.to('POST', '/api/classes/c1/pending-messages/m1/submit')).toHaveLength(2)
  })
})
