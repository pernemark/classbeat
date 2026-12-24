import { useCallback, useEffect, useRef, useState } from 'react'
import { failureOf, type ReadFailure } from '../lib/readState'

export interface Read<T> {
  /** The newest answer for the key, kept while it is read again; `undefined` until there is one. */
  data: T | undefined
  /** Why the newest read brought nothing, or `null`. */
  failure: ReadFailure | null
  /** A read is open. */
  reading: boolean
  /** The user's "Try again". Does nothing while a read is open. */
  retry: () => void
  /**
   * Reads again after a change. Never rejects: the change went through, so a read that brings nothing
   * is the read's `failure` (shown by `ReadStale`), not the action's error.
   */
  reload: () => Promise<void>
  /** Takes newer data from elsewhere (an action's answer): an open read is dropped, not shown over it. */
  replace: (data: T) => void
}

interface State<T> {
  key: string
  data: T | undefined
  failure: ReadFailure | null
  reading: boolean
}

/**
 * One read on opening (or per `key`). The read itself has a deadline (`api/client.ts` `get`), so it
 * always ends. Only the read started last may set the state, and it is aborted when the key changes
 * or the component goes away.
 */
export function useRead<T>(read: (signal: AbortSignal) => Promise<T>, key = '', enabled = true): Read<T> {
  const [state, setState] = useState<State<T>>({ key, data: undefined, failure: null, reading: true })
  const latest = useRef(read)
  useEffect(() => {
    latest.current = read
  })
  const open = useRef<AbortController | null>(null)

  const start = useCallback((forKey: string): Promise<void> => {
    open.current?.abort()
    const abort = new AbortController()
    open.current = abort
    return latest.current(abort.signal).then(
      (data) => {
        if (open.current !== abort) return
        open.current = null
        setState({ key: forKey, data, failure: null, reading: false })
      },
      (error: unknown) => {
        if (open.current !== abort) return
        open.current = null
        setState((was) => ({
          key: forKey,
          data: was.key === forKey ? was.data : undefined,
          failure: failureOf(error),
          reading: false,
        }))
      },
    )
  }, [])

  useEffect(() => {
    if (!enabled) return
    void start(key)
    return () => {
      open.current?.abort()
      open.current = null
    }
  }, [key, enabled, start])

  const retry = useCallback(() => {
    if (open.current !== null) return
    setState((was) => ({ ...was, reading: true }))
    void start(key)
  }, [key, start])
  const reload = useCallback(() => start(key), [key, start])
  const replace = useCallback(
    (data: T) => {
      open.current?.abort()
      open.current = null
      setState({ key, data, failure: null, reading: false })
    },
    [key],
  )

  const mine = state.key === key
  return {
    data: mine ? state.data : undefined,
    failure: mine ? state.failure : null,
    reading: mine ? state.reading : true,
    retry,
    reload,
    replace,
  }
}
