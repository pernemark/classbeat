import { useLayoutEffect, type RefObject } from 'react'

/**
 * When something with buttons goes away while it holds the focus (its content arrived, or the choice was
 * made), the focus goes to what contained it, or to the page, instead of being lost.
 */
export function useFocusParentOnLeave(box: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const node = box.current
    return () => {
      if (node === null || !node.contains(document.activeElement)) return
      const parent = node.parentElement
      queueMicrotask(() => {
        if (node.isConnected) return
        const target = parent?.isConnected ? parent : document.getElementById('main-content')
        if (target === null) return
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
        target.focus({ preventScroll: true })
      })
    }
  }, [box])
}
