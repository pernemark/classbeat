import { useEffect, useState } from 'react'

/** A phone as small as 320 x 568: the class chart is lower there, so that it and what belongs under it are seen. */
const QUERY = '(max-width: 40rem) and (max-height: 40rem)'

function read(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches
}

export function useSmallPhone(): boolean {
  const [small, setSmall] = useState(read)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(QUERY)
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
