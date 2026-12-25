import { useCallback, useLayoutEffect, useRef } from 'react'

/** Whether the component is still on the page: asked before a late answer sends the browser away from it. */
export function useMounted(): () => boolean {
  const mounted = useRef(true)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return useCallback(() => mounted.current, [])
}
