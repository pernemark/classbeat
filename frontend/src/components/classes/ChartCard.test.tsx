import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftSegment } from '../../api/draftTypes'
import { animationEnd, fakeAnimations, fakeObservers } from '../../test/animations'
import { ChartCard } from './ChartCard'
import { HANDOFF_FALLBACK_MS, seen } from './use-arrival'

const fake = fakeAnimations()
const observers = fakeObservers()

const SEGMENTS: DraftSegment[] = [{ name: 'Warm up', kind: 'warmup', intervals: [{ sec: 600, zone: 2, rpm: [80, 90], standing: false, cue: '' }] }]
const card = () => screen.getByTestId('chart-card')
const ghost = () => screen.queryByTestId('chart-ghost')
const observer = () => observers.made.at(-1)!

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function show(arrive: boolean, onArrived = vi.fn()) {
  return { onArrived, ...render(<ChartCard segments={SEGMENTS} title="Ride" songs={null} arrive={arrive} onArrived={onArrived} />, { wrapper: StrictMode }) }
}

/** The chart alone: no placeholder, and no draw-in that would replay it. */
function expectChartOnly() {
  expect(ghost()).toBeNull()
  expect(card()).not.toHaveAttribute('data-arrival')
  expect(card()).not.toHaveClass('chart-in')
}

describe('seen', () => {
  const at = (top: number, height = 200) => ({ top, bottom: top + height })

  it('asks for two fifths of the card, or of the screen for a card taller than it', () => {
    expect([seen(at(721), 800), seen(at(720), 800)]).toEqual([false, true])
    expect([seen(at(481, 2000), 800), seen(at(480, 2000), 800)]).toEqual([false, true])
    expect(seen(at(0, 0), 800)).toBe(false)
    // Scrolled off the top, only the foot left.
    expect([seen(at(-121), 800), seen(at(-120), 800)]).toEqual([false, true])
  })

  it('does not count what lies behind the fixed bars, unless the card is wholly on screen', () => {
    // 160 px covered: a card mostly behind them waits.
    expect([seen(at(521, 300), 800, 160), seen(at(520, 300), 800, 160)]).toEqual([false, true])
    expect(seen(at(521, 300), 800)).toBe(true) // the same card with nothing over the screen's foot
    // Flush with the bottom edge, or a fraction of a pixel past it: wholly on screen.
    expect(seen(at(600), 800, 160)).toBe(true)
    expect(seen(at(600.6), 800, 160)).toBe(true)
    expect(seen(at(602), 800, 160)).toBe(false)
  })
})

describe('ChartCard', () => {
  it('draws the chart in as before when nothing was watched', () => {
    const { onArrived } = show(false)
    expect(card()).toHaveClass('chart-in')
    expect(card()).not.toHaveAttribute('data-arrival')
    expect(ghost()).toBeNull()
    expect(onArrived).not.toHaveBeenCalled()
    expect(observers.made).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('lays the placeholder over the plot only and waits, with the chart already there', () => {
    const { onArrived } = show(true)
    expect(onArrived).toHaveBeenCalled()
    expect(card()).not.toHaveClass('chart-in')
    expect(card()).toHaveAttribute('data-arrival', 'waiting')
    expect(ghost()).toHaveAttribute('aria-hidden', 'true')
    const plot = screen.getByRole('img', { name: /Ride/ })
    expect(ghost()?.parentElement).toBe(plot.parentElement)
    expect([...(plot.parentElement?.children ?? [])]).toHaveLength(2)
    expect(observer().observed).toEqual([card()])
    // However long it waits, nothing plays unseen.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('covers the plot with the stage’s own colours, opaque: no pulse to show the chart through', () => {
    show(true)
    const bars = ghost()!.querySelector('svg')!
    expect(bars).toHaveClass('bg-ride-ground', 'motion-safe:animate-none')
    expect(bars).not.toHaveClass('bg-raised', 'motion-safe:animate-pulse')
    const fills = new Set([...bars.querySelectorAll('rect')].map((r) => r.getAttribute('class')))
    expect([...fills].sort()).toEqual(['fill-ride-bar/40', 'fill-ride-grid'])
  })

  it('stays at rest while too little is in view, and plays when enough is', () => {
    show(true)
    observer().show(0)
    observer().show(79)
    expect(card()).toHaveAttribute('data-arrival', 'waiting')
    observer().show(80)
    expect(card()).toHaveAttribute('data-arrival', 'playing')
    expect(ghost()).not.toBeNull()
  })

  it('waits for a card behind the phone’s fixed bars, and not for one wholly on screen', () => {
    fake.narrow = true
    show(true)
    observer().show(110) // on a wide screen this would do; here all of it is behind the bars
    expect(card()).toHaveAttribute('data-arrival', 'waiting')
    observer().show(200)
    expect(card()).toHaveAttribute('data-arrival', 'playing')
  })

  it('looks again when the width crosses the breakpoint, and listens only while it waits', () => {
    fake.narrow = true
    const view = show(true)
    const first = observer()
    first.show(110)
    fake.widen(false)
    expect(first.disconnected).toBe(true)
    expect(observer()).not.toBe(first)
    expect(observer().observed).toEqual([card()])
    expect(fake.listeners.size).toBe(1)
    observer().show(110)
    expect(card()).toHaveAttribute('data-arrival', 'playing')
    expect(fake.listeners.size).toBe(0)
    view.unmount()
    const gone = show(true)
    expect(fake.listeners.size).toBe(1)
    gone.unmount()
    expect(fake.listeners.size).toBe(0)
    expect(observers.made.every((o) => o.disconnected)).toBe(true)
  })

  it('plays at once when the chart is in view on arrival', () => {
    show(true)
    observer().show(200)
    expect(card()).toHaveAttribute('data-arrival', 'playing')
  })

  it('plays once: scrolling out and back, a later render and the taken flag change nothing', () => {
    const { rerender } = show(true)
    const watching = observer()
    watching.show(200)
    expect(watching.disconnected).toBe(true)
    rerender(<ChartCard segments={SEGMENTS} title="Ride" songs={null} arrive={false} />)
    expect(ghost()).not.toBeNull()
    animationEnd(ghost()!)
    expectChartOnly()
    watching.show(0)
    watching.show(200)
    rerender(<ChartCard segments={SEGMENTS} title="Ride" songs={null} arrive />)
    expectChartOnly()
    expect(observers.made.every((o) => o.disconnected)).toBe(true)
  })

  it('removes the placeholder when its wipe ends, not when an animation inside it does', () => {
    show(true)
    observer().show(200)
    animationEnd(ghost()!.querySelector('rect')!)
    expect(ghost()).not.toBeNull()
    animationEnd(ghost()!)
    expectChartOnly()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('removes the placeholder even when the wipe never runs', () => {
    show(true)
    observer().show(200)
    act(() => {
      vi.advanceTimersByTime(HANDOFF_FALLBACK_MS - 1)
    })
    expect(ghost()).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expectChartOnly()
  })

  it.each([
    ['focus', () => screen.getByRole('group', { name: /Ride/ }).focus()],
    ['a click or tap', () => fireEvent.click(screen.getByRole('img', { name: /Ride/ }))],
    ['a mouse press', () => fireEvent(screen.getByRole('img', { name: /Ride/ }), pointer('pointerdown', 'mouse'))],
    ['a mouse move', () => fireEvent(screen.getByRole('img', { name: /Ride/ }), pointer('pointermove', 'mouse'))],
  ])('shows the chart at once on %s, waiting or playing', (_, use) => {
    for (const playing of [false, true]) {
      const view = show(true)
      if (playing) observer().show(200)
      act(() => {
        use()
      })
      expectChartOnly()
      expect(observer().disconnected).toBe(true)
      view.unmount()
    }
  })

  it('takes a finger that starts a scroll on the chart for no use of it', () => {
    show(true)
    const plot = screen.getByRole('img', { name: /Ride/ })
    fireEvent(plot, pointer('pointerdown', 'touch'))
    fireEvent(plot, pointer('pointermove', 'touch'))
    expect(card()).toHaveAttribute('data-arrival', 'waiting')
  })

  it('has no handoff under reduced motion', () => {
    fake.motion = false
    const { onArrived } = show(true)
    expectChartOnly()
    expect(onArrived).toHaveBeenCalled()
    expect(observers.made).toHaveLength(0)
  })

  it('has no handoff where visibility cannot be told', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    show(true)
    expectChartOnly()
  })

  it('leaves no observer behind when it goes while waiting, and no timer while playing', () => {
    const waiting = show(true)
    const watching = observer()
    expect(watching.disconnected).toBe(false)
    waiting.unmount()
    expect(watching.disconnected).toBe(true)
    const playing = show(true)
    observer().show(200)
    expect(vi.getTimerCount()).toBe(1)
    playing.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

/** jsdom has no PointerEvent: an event with the one field the card reads. */
function pointer(type: string, pointerType: string) {
  return Object.assign(new Event(type, { bubbles: true }), { pointerType })
}
