import { useLayoutEffect, useState, type RefObject } from 'react'

/** The width of an element in CSS pixels, read before the first paint and again when it changes; 0 before that and while `on` is false. */
export function useBoxWidth(ref: RefObject<HTMLElement | null>, on: boolean): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!on || element === null) return
    const read = () => {
      setWidth(element.clientWidth)
    }
    read()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    observer?.observe(element)
    return () => {
      observer?.disconnect()
    }
  }, [ref, on])
  return on ? width : 0
}
