import { useEffect, type RefObject } from 'react'

/**
 * Stops what runs when its place on the page can no longer be seen: the page is hidden or left, or
 * the element is taken off the screen (the class page's other tab on a phone).
 */
export function useStopWhenHidden(element: RefObject<HTMLElement | null>, stop: () => void): void {
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden') stop()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', stop)
    const node = element.current
    const observer =
      node === null || typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(([entry]) => {
            if (entry?.contentRect.width === 0) stop()
          })
    if (node !== null) observer?.observe(node)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', stop)
      observer?.disconnect()
    }
  }, [element, stop])
}
