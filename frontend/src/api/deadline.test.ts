import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, reason } from '../test/fakeApi'
import { ApiError, request } from './client'
import { ANSWER_TIMEOUT_MS, NoAnswerError, OutcomeUnknownError, withDeadline } from './deadline'
import { errorMessage } from './messages'

const NEVER = () => new Promise<never>(() => undefined)

/** The rejection, watched from the start so advancing the clock never leaves it unhandled. */
function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => 'answered',
    (error: unknown) => error,
  )
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('withDeadline', () => {
  it('gives the value, and no timer stays behind', async () => {
    await expect(withDeadline(() => Promise.resolve(7), 1000)).resolves.toBe(7)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects at the deadline and aborts the task', async () => {
    let seen: AbortSignal | undefined
    const failed = failure(
      withDeadline((signal) => {
        seen = signal
        return NEVER()
      }, 1000),
    )
    await vi.advanceTimersByTimeAsync(999)
    expect(seen?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await failed).toBeInstanceOf(NoAnswerError)
    expect(seen?.aborted).toBe(true)
  })

  it('passes the caller’s abort on, also one from before the start', async () => {
    const outer = new AbortController()
    const untilAborted = (signal: AbortSignal) =>
      new Promise<never>((_, reject) => {
        const stop = () => {
          reject(signal.reason as Error)
        }
        if (signal.aborted) stop()
        else signal.addEventListener('abort', stop)
      })
    const failed = failure(withDeadline(untilAborted, 1000, outer.signal))
    const left = new Error('left the page')
    outer.abort(left)
    expect(await failed).toBe(left)
    expect(await failure(withDeadline(untilAborted, 1000, outer.signal))).toBe(left)
  })
})

describe('a request with a deadline', () => {
  it.each([
    ['the request', { 'POST /api/x': NEVER }],
    ['the CSRF read before it', { 'GET /api/auth/session': NEVER, 'POST /api/x': {} }],
    ['the repeat after a refused token', { 'POST /api/x': (_: unknown, headers: Headers) => (headers.get('X-CSRF-Token') === 'csrf-anon' ? reason(403, 'csrf_token_invalid') : {}), 'GET /api/auth/session': sessionOnce() }],
  ])('ends when %s gets no answer', async (_name, routes) => {
    fakeApi(routes)
    const failed = failure(request('POST', '/api/x', { body: {}, timeoutMs: 1000 }))
    await vi.advanceTimersByTimeAsync(1000)
    const error = await failed
    expect(error).toBeInstanceOf(NoAnswerError)
    expect(errorMessage(error)).toBe('We stopped waiting for the server. It is safe to try again.')
  })

  it('has none unless asked for: a save whose outcome matters is not cut off', async () => {
    fakeApi({ 'POST /api/x': NEVER })
    let settled = false
    void failure(request('POST', '/api/x', { body: {} })).then(() => {
      settled = true
    })
    await vi.advanceTimersByTimeAsync(600_000)
    expect(settled).toBe(false)
  })
})

describe('a request that listens on', () => {
  const change = (refusals?: readonly string[]) => {
    const listener = vi.fn()
    return { listener, sent: request('POST', '/api/x', { body: {}, listener, refusals }) }
  }

  it('says when the answer is late, is never aborted, and gives the answer that comes', async () => {
    let answer!: (value: object) => void
    fakeApi({ 'POST /api/x': () => new Promise<object>((resolve) => { answer = resolve }) })
    const { listener, sent } = change()
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS - 1)
    expect(listener).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(listener.mock.calls).toEqual([[true]])
    const [, init] = vi.mocked(fetch).mock.lastCall ?? []
    expect(init?.signal).toBeUndefined()
    answer({ ok: 1 })
    await expect(sent).resolves.toEqual({ ok: 1 })
    expect(listener.mock.calls).toEqual([[true], [false]])
  })

  it.each([
    ['a lost connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a gateway error', () => reason(502, 'bad_gateway')],
    ['an error after the change was stored', () => reason(500, 'internal')],
    ['a 503 that is not "busy"', () => reason(503, 'unavailable')],
    ['a "busy" that may come after the commit', () => reason(503, 'busy')],
  ])('does not know the outcome after %s', async (_name, answer) => {
    fakeApi({ 'POST /api/x': answer })
    expect(await failure(change().sent)).toBeInstanceOf(OutcomeUnknownError)
  })

  it('knows that a busy server did nothing where the call says so, and only that', async () => {
    fakeApi({ 'POST /api/x': () => reason(503, 'busy') })
    expect(await failure(change(['busy']).sent)).toBeInstanceOf(ApiError)
    fakeApi({ 'POST /api/x': () => reason(503, 'unavailable') })
    expect(await failure(change(['busy']).sent)).toBeInstanceOf(OutcomeUnknownError)
  })

  it('gives up on the CSRF read before it, when nothing was sent', async () => {
    const api = fakeApi({ 'GET /api/auth/session': NEVER, 'POST /api/x': {} })
    const { listener, sent } = change()
    const failed = failure(sent)
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS)
    expect(await failed).toBeInstanceOf(NoAnswerError)
    expect(listener).not.toHaveBeenCalled()
    expect(api.to('POST', '/api/x')).toHaveLength(0)
  })
})

function sessionOnce() {
  let reads = 0
  return () => (++reads === 1 ? { authenticated: false, csrf_token: 'csrf-anon' } : NEVER())
}
