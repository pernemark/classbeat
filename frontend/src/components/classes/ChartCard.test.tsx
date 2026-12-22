import { act, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftSegment } from '../../api/draftTypes'
import { animationEnd } from '../../test/animations'
import { ChartCard, HANDOFF_FALLBACK_MS } from './ChartCard'

const SEGMENTS: DraftSegment[] = [{ name: 'Warm up', kind: 'warmup', intervals: [{ sec: 600, zone: 2, rpm: [80, 90], standing: false, cue: '' }] }]
const card = () => screen.getByTestId('chart-card')
const ghost = () => screen.queryByTestId('chart-ghost')

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function show(arrive: boolean, onArrived = vi.fn()) {
  return { onArrived, ...render(<ChartCard segments={SEGMENTS} title="Ride" songs={null} arrive={arrive} onArrived={onArrived} />, { wrapper: StrictMode }) }
}

describe('ChartCard', () => {
  it('draws the chart in as before when nothing was watched', () => {
    const { onArrived } = show(false)
    expect(card()).toHaveClass('chart-in')
    expect(card()).not.toHaveAttribute('data-arrival')
    expect(ghost()).toBeNull()
    expect(onArrived).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('lays the placeholder over the plot only, as a picture, with the chart already there', () => {
    const { onArrived } = show(true)
    expect(onArrived).toHaveBeenCalled()
    expect(card()).not.toHaveClass('chart-in')
    expect(card()).toHaveAttribute('data-arrival', 'true')
    expect(ghost()).toHaveAttribute('aria-hidden', 'true')
    expect(ghost()?.querySelector('.ghost-bars')).not.toBeNull()
    const plot = screen.getByRole('img', { name: /Ride/ })
    expect(plot).toBeInTheDocument()
    expect(ghost()?.parentElement).toBe(plot.parentElement)
    expect([...(plot.parentElement?.children ?? [])]).toHaveLength(2)
  })

  it('removes the placeholder when its wipe ends, not when an animation inside it does', () => {
    show(true)
    const bar = ghost()!.querySelector('rect')!
    animationEnd(bar)
    expect(ghost()).not.toBeNull()
    animationEnd(ghost()!)
    expect(ghost()).toBeNull()
    expect(card()).not.toHaveAttribute('data-arrival')
    expect(card()).not.toHaveClass('chart-in') // or the chart would be drawn in a second time
    expect(vi.getTimerCount()).toBe(0)
  })

  it('removes the placeholder even when the wipe never runs', () => {
    show(true)
    act(() => {
      vi.advanceTimersByTime(HANDOFF_FALLBACK_MS - 1)
    })
    expect(ghost()).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(ghost()).toBeNull()
    expect(card()).not.toHaveAttribute('data-arrival')
  })

  it('plays once: neither a later render nor the taken flag brings it back or cuts it short', () => {
    const { rerender } = show(true)
    rerender(<ChartCard segments={SEGMENTS} title="Ride" songs={null} arrive={false} />)
    expect(ghost()).not.toBeNull()
    animationEnd(ghost()!)
    rerender(<ChartCard segments={SEGMENTS} title="Ride" songs={null} arrive />)
    expect(ghost()).toBeNull()
  })

  it('leaves no timer behind', () => {
    const { unmount } = show(true)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
