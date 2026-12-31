import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../../api/classes'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { SIGNED_IN, fakeApi } from '../../test/fakeApi'
import { useComposerDriver } from './useComposerDriver'

// A late answer of one run says nothing about a newer one, or about the state after it (#1652).

const FILL = '/api/classes/c1/fill-songs'
const summary = (openJob: object | null = null) =>
  ({ id: 'c1', currentRevisionId: 'r1', openJob, composer: { fill: null, savePending: null } }) as unknown as ClassSummary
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
