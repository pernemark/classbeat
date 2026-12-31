import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as classes from '../api/classes'
import { ApiError } from '../api/client'
import { useClassData } from './useClassData'

vi.mock('../api/classes')

// #1519: the class summary, the revisions and the conversation are three reads. A job that ends
// between them must never leave the summary newer than the conversation: the summary then has no
// open job, so the page watches nothing and shows the request as unanswered for good.
describe('useClassData read order', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('reads the revisions and the conversation only after the summary answered', async () => {
    const calls: string[] = []
    let answerSummary: (value: classes.ClassSummary) => void = () => undefined
    vi.mocked(classes.getClass).mockImplementation(() => {
      calls.push('summary')
      return new Promise((resolve) => {
        answerSummary = resolve
      })
    })
    vi.mocked(classes.listRevisions).mockImplementation(() => {
      calls.push('revisions')
      return Promise.resolve([])
    })
    vi.mocked(classes.listMessages).mockImplementation(() => {
      calls.push('messages')
      return Promise.resolve([])
    })

    const { result } = renderHook(() => useClassData('c1'))
    await Promise.resolve()
    expect(calls).toEqual(['summary'])

    answerSummary({ id: 'c1' } as classes.ClassSummary)
    await waitFor(() => {
      expect(result.current.state.status).toBe('ready')
    })
    expect(calls).toEqual(['summary', 'revisions', 'messages'])
  })
})

// #1688: a 429 on the class read after a job left the page at "Try again".
describe('useClassData turned away for now', () => {
  const turnedAway = (status: number, retryAfter: number | null) => new ApiError(status, 'rate_limited', retryAfter, undefined)

  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    vi.mocked(classes.listRevisions).mockResolvedValue([])
    vi.mocked(classes.listMessages).mockResolvedValue([])
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  // One second at a time: each read again is a render and its effect.
  const seconds = async (count: number) => {
    for (let i = 0; i < count; i += 1) await pass(1000)
  }
  const read = () => vi.mocked(classes.getClass)

  it.each([429, 503])('reads again after the Retry-After of a %i', async (status) => {
    read().mockRejectedValueOnce(turnedAway(status, 7)).mockResolvedValue({ id: 'c1' } as classes.ClassSummary)
    const { result } = renderHook(() => useClassData('c1'))
    await pass(6999)
    expect(result.current.state.status).toBe('failed')
    expect(read()).toHaveBeenCalledTimes(1)
    await pass(1)
    expect(result.current.state.status).toBe('ready')
  })

  it('does so three times in a row and then leaves it to the user', async () => {
    read().mockRejectedValue(turnedAway(429, 1))
    renderHook(() => useClassData('c1'))
    await seconds(20)
    expect(read()).toHaveBeenCalledTimes(4)
  })

  it('counts anew after a read that answered', async () => {
    read().mockRejectedValue(turnedAway(429, 1))
    const { result } = renderHook(() => useClassData('c1'))
    await seconds(20)
    read().mockResolvedValueOnce({ id: 'c1' } as classes.ClassSummary)
    act(() => {
      result.current.changed()
    })
    await pass(0)
    read().mockClear()
    act(() => {
      result.current.changed()
    })
    await seconds(20)
    expect(read()).toHaveBeenCalledTimes(4)
    expect(result.current.behind).toBe(true)
  })

  it.each([
    ['names no wait', turnedAway(429, null)],
    ['names a long wait', turnedAway(429, 3600)],
    ['is another failure', turnedAway(500, 1)],
  ])('waits for the user when the answer %s', async (_name, error) => {
    read().mockRejectedValue(error)
    renderHook(() => useClassData('c1'))
    await pass(7_200_000)
    expect(read()).toHaveBeenCalledTimes(1)
  })

  it('drops the wait when the user reads again first', async () => {
    read().mockRejectedValueOnce(turnedAway(429, 5)).mockResolvedValue({ id: 'c1' } as classes.ClassSummary)
    const { result } = renderHook(() => useClassData('c1'))
    await pass(1000)
    act(() => {
      result.current.reload()
    })
    await pass(0)
    expect(result.current.state.status).toBe('ready')
    await pass(60_000)
    expect(read()).toHaveBeenCalledTimes(2)
  })

  it('asks for nothing more once the page is left', async () => {
    read().mockRejectedValue(turnedAway(429, 5))
    const { unmount } = renderHook(() => useClassData('c1'))
    await pass(0)
    unmount()
    await pass(60_000)
    expect(read()).toHaveBeenCalledTimes(1)
  })
})
