import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepListening } from './deadline'
import { countSlow, isSlow, SLOW_AFTER_MS, subscribeSlow } from './slow'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it('counts each request once, and tells who listens', () => {
  const told = vi.fn()
  const leave = subscribeSlow(told)
  const first = countSlow()
  const second = countSlow()
  first()
  first()
  expect(isSlow()).toBe(true)
  second()
  expect(isSlow()).toBe(false)
  expect(told).toHaveBeenCalledTimes(4)
  leave()
  countSlow()()
  expect(told).toHaveBeenCalledTimes(4)
})

describe('keepListening', () => {
  function sent(ms?: number) {
    let answer!: () => void
    let fail!: () => void
    const exchange = () =>
      new Promise<void>((resolve, reject) => {
        answer = resolve
        fail = () => {
          reject(new TypeError('lost'))
        }
      })
    const listener = vi.fn()
    const done = keepListening(exchange, listener, ms).catch(() => undefined)
    return { listener, done, answer: () => { answer() }, fail: () => { fail() } }
  }

  it.each(['answer', 'fail'] as const)('counts from the threshold until the %s', async (end) => {
    const call = sent()
    await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS - 1)
    expect(isSlow()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(isSlow()).toBe(true)
    call[end]()
    await call.done
    expect(isSlow()).toBe(false)
    expect(call.listener).not.toHaveBeenCalled()
  })

  it('stops counting when the listener is told that it is late, and tells it as before', async () => {
    const call = sent()
    await vi.advanceTimersByTimeAsync(35_000)
    expect(isSlow()).toBe(false)
    expect(call.listener.mock.calls).toEqual([[true]])
    call.answer()
    await call.done
    expect(call.listener.mock.calls).toEqual([[true], [false]])
    expect(isSlow()).toBe(false)
  })

  it('never counts a call that is late before the threshold', async () => {
    sent(SLOW_AFTER_MS / 2)
    await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS * 2)
    expect(isSlow()).toBe(false)
  })
})
