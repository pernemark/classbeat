import { useEffect, useRef } from 'react'
import type { Start } from './useStart'

/**
 * A press that may have started a job (`useStart`): the class is read again, so that a job that did start
 * shows itself. Once when its answer is late, once more when it is lost, and when an earlier one did start.
 */
export function useDoubtReload({ unknown, pending, other }: Pick<Start, 'unknown' | 'pending' | 'other'>, reload: () => void) {
  const latest = useRef(reload)
  useEffect(() => {
    latest.current = reload
  })
  useEffect(() => {
    if (unknown || other) latest.current()
  }, [unknown, pending, other])
}
