import { useCallback, useEffect, useState, type RefObject } from 'react'

/** The wipe takes 0.6 s (motion-class.css); this ends it if its end is never reported. */
export const HANDOFF_FALLBACK_MS = 1000

/** How much of the chart's card must be on screen before the wipe starts. */
export const SEEN_SHARE = 0.4

/** `waiting`: the placeholder lies over the plot; `playing`: the wipe; null: only the chart. */
export type Arrival = 'waiting' | 'playing' | null

// Fine steps, so a card taller than the screen, which only ever reaches a small ratio, is still reported.
const THRESHOLDS = Array.from({ length: 41 }, (_, i) => i / 40)

/** Whether enough is in view: a share of the card, or of the screen for a card taller than it. */
export function seen(visibleHeight: number, boxHeight: number, viewportHeight: number): boolean {
  return visibleHeight > 0 && visibleHeight >= SEEN_SHARE * Math.min(boxHeight, viewportHeight)
}

// Below the `lg` width the action bar and the navigation are fixed over the bottom of the screen: a
// card behind them is not seen, so that strip does not count.
const rootMargin = () => (window.matchMedia('(max-width: 1023px)').matches ? '0px 0px -20% 0px' : '0px')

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
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1)
        if (entry === undefined || !entry.isIntersecting) return
        const viewport = entry.rootBounds?.height ?? window.innerHeight
        if (!seen(entry.intersectionRect.height, entry.boundingClientRect.height, viewport)) return
        setArrival('playing') // the cleanup disconnects
      },
      { threshold: THRESHOLDS, rootMargin: rootMargin() },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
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
