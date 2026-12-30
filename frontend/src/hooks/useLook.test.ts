import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useLook } from './useLook'

function slow() {
  const open: ((seen: string) => void)[] = []
  const hook = renderHook(() => useLook<string, 'not' | 'went'>(() => new Promise((resolve) => open.push(resolve))))
  const judge = vi.fn((seen: string) => (seen === 'went' ? ('went' as const) : ('not' as const)))
  return {
    judge,
    verdict: () => hook.result.current.verdict,
    look: () => act(() => { void hook.result.current.look(judge) }),
    forget: () => act(() => { hook.result.current.forget() }),
    leave: hook.unmount,
    give: (nth: number, seen: string) => act(async () => { open[nth]?.(seen); await Promise.resolve() }),
  }
}

describe('a look that is slower than what came after it', () => {
  it('counts for nothing once a newer one was started', async () => {
    const page = slow()
    page.look()
    page.look()
    await page.give(1, 'went')
    await page.give(0, 'not')
    expect(page.verdict()).toBe('went')
    expect(page.judge).toHaveBeenCalledExactlyOnceWith('went')
  })

  it('counts for nothing once the write was answered or another was sent, or the page is gone', async () => {
    const page = slow()
    page.look()
    page.forget()
    await page.give(0, 'went')
    expect(page.verdict()).toBeNull()
    page.look()
    page.leave()
    await page.give(1, 'went')
    expect(page.judge).not.toHaveBeenCalled()
  })
})
