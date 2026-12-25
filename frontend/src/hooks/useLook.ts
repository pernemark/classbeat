import { useCallback, useEffect, useRef, useState } from 'react'

/** `unread`: it could not be read either, so nothing is known. */
export type Look<V> = V | 'checking' | 'unread' | null

/**
 * Finds out from what the server says now what a write with no answer did. `read` rejects when it cannot
 * be read; `judge` reads the answer. Only the newest look counts, and none after `forget` (the write was
 * answered, or another one was sent) or when the page is gone.
 */
export function useLook<S, V extends string>(read: () => Promise<S>) {
  const [verdict, setVerdict] = useState<Look<V>>(null)
  const latest = useRef(0)
  const reader = useRef(read)
  useEffect(() => {
    reader.current = read
  })

  useEffect(
    () => () => {
      latest.current += 1
    },
    [],
  )

  const look = useCallback(async (judge: (seen: S) => Look<V>): Promise<void> => {
    const mine = ++latest.current
    setVerdict('checking')
    let found: { seen: S } | null
    try {
      found = { seen: await reader.current() }
    } catch {
      found = null
    }
    if (mine === latest.current) setVerdict(found === null ? 'unread' : judge(found.seen))
  }, [])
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
