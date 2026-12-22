import { useCallback, useEffect, useState, type RefObject } from 'react'

/** The wipe takes 0.6 s (motion-class.css); this ends it if its end is never reported. */
export const HANDOFF_FALLBACK_MS = 1000

/** How much of the chart's card must be on screen before the wipe starts. */
export const SEEN_SHARE = 0.4

/** `waiting`: the placeholder lies over the plot; `playing`: the wipe; null: only the chart. */
export type Arrival = 'waiting' | 'playing' | null

// Fine steps, so a card taller than the screen, which only ever reaches a small ratio, is still
// reported; the last ones so that a card coming wholly into view is.
const THRESHOLDS = [...Array.from({ length: 41 }, (_, i) => i / 40), 0.99, 0.995].sort()

// Below the `lg` width the action bar and the navigation are fixed over the bottom of the screen: a
// card behind them is not seen, so that share of the screen does not count.
const NARROW = '(max-width: 1023px)'
const COVERED_SHARE = 0.2

/**
 * Whether the card (`top` and `bottom` in the screen's own pixels) is seen. A card wholly on screen
 * always is, whatever lies over its foot. Otherwise: two fifths of it, or of the screen for a card
 * taller than that, above the `covered` strip at the bottom.
 */
export function seen({ top, bottom }: { top: number; bottom: number }, viewportHeight: number, covered = 0): boolean {
  const height = bottom - top
  if (height <= 0) return false
  if (top >= -1 && bottom <= viewportHeight + 1) return true // within a pixel: flush with an edge
  const floor = viewportHeight - covered
  const visible = Math.min(bottom, floor) - Math.max(top, 0)
  return visible > 0 && visible >= SEEN_SHARE * Math.min(height, floor)
}

const canPlay = () =>
  typeof window.IntersectionObserver === 'function' && window.matchMedia('(prefers-reduced-motion: no-preference)').matches

/**
 * The course of one handoff on the card `box` (ADR 0013 section 2, amendment of 2026-12-22): it
 * waits until the card is seen, plays once and is over. `arrive` counts only on the first render.
 * Where nothing may move, or visibility cannot be told, there is no handoff. `finish` ends it at once.
 */
export function useArrival(arrive: boolean, box: RefObject<Element | null>): { arrival: Arrival; finish: () => void } {
  const [arrival, setArrival] = useState<Arrival>(() => (arrive && canPlay() ? 'waiting' : null))
  const finish = useCallback(() => {
    setArrival(null)
  }, [])

  useEffect(() => {
    const element = box.current
    if (arrival !== 'waiting' || element === null) return
    const narrow = window.matchMedia(NARROW)
    const report: IntersectionObserverCallback = (entries) => {
      const entry = entries.at(-1)
      if (entry === undefined || !entry.isIntersecting) return
      const viewport = entry.rootBounds?.height ?? window.innerHeight
      if (!seen(entry.boundingClientRect, viewport, narrow.matches ? COVERED_SHARE * viewport : 0)) return
      setArrival('playing') // the cleanup disconnects
    }
    let observer: IntersectionObserver | null = null
    // A new observer reports at once, so a card the other layout already shows does not go on waiting.
    const watch = () => {
      observer?.disconnect()
      observer = new IntersectionObserver(report, { threshold: THRESHOLDS })
      observer.observe(element)
    }
    watch()
    narrow.addEventListener('change', watch)
    return () => {
      narrow.removeEventListener('change', watch)
      observer?.disconnect()
    }
  }, [arrival, box])

  useEffect(() => {
    if (arrival !== 'playing') return
    const timer = window.setTimeout(finish, HANDOFF_FALLBACK_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [arrival, finish])

  return { arrival, finish }
}
