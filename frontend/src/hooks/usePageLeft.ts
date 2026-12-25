import { useCallback, useEffect, useRef } from 'react'
import { splitPath } from '../router/paths'

/** The page in the address, whatever its language. */
const pageNow = () => splitPath(window.location.pathname).path

/**
 * Called at a press, gives a question to ask later: was the page of that press left since? A part of the page
 * that is gone while the page stays (a dialog that closes at the press, an effect that runs again) is not that.
 */
export function usePageLeft(): () => () => boolean {
  const mounted = useRef(true)
  /** The page that was in the address when this part went away. */
  const goneTo = useRef('')
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      goneTo.current = pageNow()
    }
  }, [])
  return useCallback(() => {
    const page = pageNow()
    return () => !mounted.current && (goneTo.current !== page || pageNow() !== page)
  }, [])
}
