import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Approval } from '../../lib/composer/approval_model'
import type { ClassStep } from '../../lib/composer/classStep_policy'
import { ARM_MS, useApproveSheet } from './useApproveSheet'

const SHOWN: Approval = { jobId: 'j1', listId: 'l1', contentHash: 'h1', classRevisionId: 'r1' }
const GO: ClassStep = { kind: 'approve', wait: null }

// `press` itself refuses, whatever the button that calls it looks like.
describe('pressing the sheet’s button', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  function sheet() {
    const send = vi.fn(() => Promise.resolve(false))
    const view = renderHook(({ now, step }: { now: Approval | null; step: ClassStep }) => useApproveSheet(now, step, { send, clear: vi.fn() }), {
      initialProps: { now: SHOWN, step: GO },
    })
    act(() => { view.result.current.open() })
    const press = () => { act(() => { view.result.current.press() }) }
    return { send, view, press }
  }

  it('sends nothing in the time of a double click, then exactly what was shown', () => {
    const { send, press } = sheet()
    act(() => { vi.advanceTimersByTime(ARM_MS - 1) })
    press()
    expect(send).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    press()
    expect(send.mock.calls).toEqual([[SHOWN]])
  })

  it.each<[string, Approval | null, ClassStep]>([
    ['another list waits', { ...SHOWN, listId: 'l2', contentHash: 'h2' }, GO],
    ['nothing waits', null, GO],
    ['a message is pending', SHOWN, { kind: 'approve', wait: 'message' }],
    ['the next step is another', SHOWN, { kind: 'none' }],
  ])('sends nothing when %s by now', (_, now, step) => {
    const { send, view, press } = sheet()
    act(() => { vi.advanceTimersByTime(ARM_MS) })
    view.rerender({ now, step } as { now: Approval; step: ClassStep })
    press()
    expect(send).not.toHaveBeenCalled()
  })
})
