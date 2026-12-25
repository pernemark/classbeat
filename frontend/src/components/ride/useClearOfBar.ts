import { useEffect, type RefObject } from 'react'

/** Air between the message and the bar. */
const GAP_PX = 8

/** Everything that stands fixed at the bottom of a phone's page: the class bar, the save bar, the tab bar, the cookie notice. */
const BARS = '[data-class-bar], [data-bottom-bar], [data-tab-bar], .cookie-notice'

/** Where the lowest free line of the window is, from the bars as they stand now. */
function freeBottom(): number {
  const tops = [...document.querySelectorAll(BARS)]
    .filter((bar) => getComputedStyle(bar).position === 'fixed')
    .map((bar) => bar.getBoundingClientRect())
    .filter((box) => box.height > 0)
    .map((box) => box.top)
  return Math.min(window.innerHeight, ...tops)
}

/**
 * Scrolls the page just enough that `ref` stands clear of the bars at the bottom, each time `said` changes to
 * something, and only when it is covered. Focus stays where it is.
 */
export function useClearOfBar(ref: RefObject<HTMLElement | null>, said: string | null): void {
  useEffect(() => {
    const node = ref.current
    if (said === null || node === null) return
    const covered = node.getBoundingClientRect().bottom + GAP_PX - freeBottom()
    if (covered <= 0) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollBy({ top: covered, behavior: still ? 'auto' : 'smooth' })
  }, [ref, said])
}
