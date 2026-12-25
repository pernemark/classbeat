import { useCallback, useEffect, useRef, useState } from 'react'
import type { SessionState } from '../api/auth'
import { useSession } from './SessionContext'

/** `unread`: the session could not be read either, so nothing is known. */
export type Look<V> = V | 'checking' | 'unread' | null

/**
 * Finds out from the session what a sign-in, a sign-out or another write with no answer did. `judge`
 * reads the answer; nothing is offered before it has. Only the newest look counts, and none after
 * `forget` (the write was answered, or another one was sent) or when the page is gone.
 */
export function useSessionLook<V extends string>() {
  const { refresh } = useSession()
  const [verdict, setVerdict] = useState<Look<V>>(null)
  const latest = useRef(0)

  useEffect(
    () => () => {
      latest.current += 1
    },
    [],
  )

  const look = useCallback(
    async (judge: (seen: SessionState) => Look<V>): Promise<void> => {
      const mine = ++latest.current
      setVerdict('checking')
      const seen = await refresh()
      if (mine === latest.current) setVerdict(seen === null ? 'unread' : judge(seen))
    },
    [refresh],
  )
  const forget = useCallback(() => {
    latest.current += 1
    setVerdict(null)
  }, [])
  /** Sets what is known without a look of its own. */
  const say = useCallback((known: V) => {
    latest.current += 1
    setVerdict(known)
  }, [])
  return { verdict, look, forget, say }
}
