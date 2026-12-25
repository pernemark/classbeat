import { useEffect, useState } from 'react'

/**
 * A small phone (320 x 568, 360 x 640, 375 x 667): the class chart is lower there, so that it and what
 * belongs under it are seen. By the height of the screen and not of the window, which changes when the
 * browser's own bar hides: the chart would change its height under the finger.
 */
export const SMALL_PHONE = '(max-width: 40rem) and (max-device-height: 42rem)'

function read(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(SMALL_PHONE).matches
}

export function useSmallPhone(): boolean {
  const [small, setSmall] = useState(read)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(SMALL_PHONE)
    const update = () => {
      setSmall(read())
    }
    update()
    list.addEventListener('change', update)
    return () => {
      list.removeEventListener('change', update)
    }
  }, [])
  return small
}
