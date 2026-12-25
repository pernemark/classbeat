import { useEffect, useState } from 'react'

/** The width the class page puts the chat beside the class from: Tailwind's `lg`, in its own unit. */
const QUERY = '(min-width: 64rem)'

function read(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches
}

/**
 * Whether the class page shows two columns. Its one primary button is then in the title line, and in
 * the bottom bar otherwise; it is rendered in one of the two, so it is one button to a screen reader.
 */
export function useTwoColumns(): boolean {
  const [two, setTwo] = useState(read)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(QUERY)
    const update = () => {
      setTwo(read())
    }
    update()
    list.addEventListener('change', update)
    return () => {
      list.removeEventListener('change', update)
    }
  }, [])
  return two
}
