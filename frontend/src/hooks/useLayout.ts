import { useEffect, useState } from 'react'

/** ADR 0013 section 4 and Afterburn A2: a top bar from 640 px ('wide'), a tab bar below ('phone'). */
export type Layout = 'phone' | 'wide'

const WIDE = '(min-width: 640px)'
/** From here the signed-out header holds the language picker; below it the footer does (ADR 0043). */
const HEADER_PICKER = '(min-width: 35rem)'

function read(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(query).matches
}

/** Whether the media query holds now; false where there is no `matchMedia`. */
function useMatches(query: string): boolean {
  const [matches, setMatches] = useState(() => read(query))
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const update = () => {
      setMatches(read(query))
    }
    update()
    list.addEventListener('change', update)
    return () => {
      list.removeEventListener('change', update)
    }
  }, [query])
  return matches
}

export function useLayout(): Layout {
  return useMatches(WIDE) ? 'wide' : 'phone'
}

export function usePickerInHeader(): boolean {
  return useMatches(HEADER_PICKER)
}
