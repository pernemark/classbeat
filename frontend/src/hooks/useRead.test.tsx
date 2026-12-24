import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { describe, expect, it } from 'vitest'
import { NoAnswerError } from '../api/deadline'
import { useRead } from './useRead'

/** Reads the test answers one by one. */
function reads() {
  const asked: { signal: AbortSignal; give: (value: string) => void; fail: (error: Error) => void }[] = []
  const read = (signal: AbortSignal) =>
    new Promise<string>((give, fail) => {
      asked.push({ signal, give, fail })
    })
  return { asked, read }
}

async function settle(work: () => void) {
  await act(async () => {
    work()
    await Promise.resolve()
  })
}

describe('useRead', () => {
  it('drops an open read when newer data is put in, so a late answer is never shown over it', async () => {
    const { asked, read } = reads()
    const { result } = renderHook(() => useRead(read))
    act(() => {
      result.current.replace('newer')
    })
    await settle(() => asked[0]!.give('old'))
    expect(result.current.data).toBe('newer')
    expect(asked[0]!.signal.aborted).toBe(true)
  })

  it('shows only the read of the current key', async () => {
    const { asked, read } = reads()
    const { result, rerender } = renderHook(({ id }) => useRead(read, id), { initialProps: { id: 'a' } })
    await settle(() => asked[0]!.give('of a'))
    rerender({ id: 'b' })
    expect(result.current.data).toBeUndefined()
    rerender({ id: 'c' })
    await settle(() => asked[1]!.give('late, of b'))
    expect(result.current.data).toBeUndefined()
    await settle(() => asked[2]!.give('of c'))
    expect(result.current.data).toBe('of c')
  })

  it('aborts when the component goes away', () => {
    const { asked, read } = reads()
    const { unmount } = renderHook(() => useRead(read))
    unmount()
    expect(asked[0]!.signal.aborted).toBe(true)
  })

  it('keeps one read open under StrictMode, and a retry does not stack another', async () => {
    const { asked, read } = reads()
    const { result } = renderHook(() => useRead(read), { wrapper: StrictMode })
    expect(asked.filter((one) => !one.signal.aborted)).toHaveLength(1)
    await settle(() => asked.at(-1)!.fail(new NoAnswerError()))
    expect(result.current.failure).toBe('unanswered')
    const before = asked.length
    act(() => {
      result.current.retry()
      result.current.retry()
    })
    expect(asked).toHaveLength(before + 1)
    expect(result.current.reading).toBe(true)
    await settle(() => asked.at(-1)!.give('here'))
    expect(result.current).toMatchObject({ data: 'here', failure: null, reading: false })
  })

  it('keeps the shown data when reading again fails, and tells the caller', async () => {
    const { asked, read } = reads()
    const { result } = renderHook(() => useRead(read))
    await settle(() => asked[0]!.give('shown'))
    let again!: Promise<void>
    act(() => {
      again = result.current.reload()
    })
    const rejected = expect(again).rejects.toThrow('boom')
    await settle(() => asked[1]!.fail(new Error('boom')))
    await rejected
    expect(result.current).toMatchObject({ data: 'shown', failure: 'failed' })
  })
})
