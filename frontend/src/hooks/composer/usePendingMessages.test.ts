import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import * as api from '../../api/pendingMessages'
import { usePendingMessages } from './usePendingMessages'

vi.mock('../../api/pendingMessages')

// `goOn` settles a lost message only once a read has not found it (#1688, N8).
describe('going on without a lost message', () => {
  it('does nothing while it is on its way or not yet looked for, and clears it once it was not found', async () => {
    let answer: (found: api.PendingMessage[]) => void = () => undefined
    vi.mocked(api.listPending).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve
        }),
    )
    const { result } = renderHook(() => usePendingMessages('c1', 1, true))

    act(() => {
      result.current.news.sending('m1')
    })
    act(() => {
      result.current.goOn()
    })
    expect(result.current.sending).toBe(true)

    act(() => {
      result.current.news.lost('m1')
    })
    act(() => {
      result.current.goOn()
    })
    expect(result.current.lost).toBe('unsure')

    act(() => {
      answer([])
    })
    await waitFor(() => {
      expect(result.current.lost).toBe('notFound')
    })
    act(() => {
      result.current.goOn()
    })
    expect(result.current.lost).toBeNull()
  })
})
