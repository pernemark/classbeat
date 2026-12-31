import { useCallback, useEffect, useRef, useState } from 'react'
import { useRead } from '../../hooks/useRead'
import type { ReadFailure } from '../../lib/readState'
import { isReason, useMfaRequired } from './StepUp'

export interface AdminRead<T> {
  data: T | undefined
  failure: ReadFailure | null
  /** What the newest failed read threw: the words for a refusal. */
  error: unknown
  reading: boolean
  /** `data` is what another key of the group brought: what is asked for is not here yet. */
  other: boolean
  retry: () => void
  /** Reads what is asked for now, also when called by an answer that comes after the page moved on. */
  reload: () => void
  replace: (data: T) => void
}

/**
 * `useRead` for an admin page: a lapsed two-factor check goes to the prompt, and the page keeps waiting
 * behind it. `group`: while another key of the same group is read (a next page), the rows that are there
 * stay; when that read brings nothing they go, because they answer another question.
 */
export function useAdminRead<T>(read: (signal: AbortSignal) => Promise<T>, key = '', group = key): AdminRead<T> {
  const onMfaRequired = useMfaRequired()
  const [error, setError] = useState<unknown>(null)
  const got = useRead<T>(
    (signal) =>
      read(signal).catch((caught: unknown) => {
        if (signal.aborted) throw caught
        if (isReason(caught, 403, 'mfa_required')) {
          onMfaRequired()
          return new Promise<T>(() => undefined)
        }
        setError(() => caught)
        throw caught
      }),
    key,
  )
  const [held, setHeld] = useState<{ group: string; data: T } | null>(null)
  if (got.data !== undefined && (held === null || held.data !== got.data || held.group !== group)) {
    setHeld({ group, data: got.data })
  }
  const newest = useRef(got.reload)
  useEffect(() => {
    newest.current = got.reload
  })
  const reload = useCallback(() => {
    void newest.current()
  }, [])
  const kept = got.failure === null && held?.group === group ? held.data : undefined
  return {
    data: got.data ?? kept,
    failure: got.failure,
    error,
    reading: got.reading,
    other: got.data === undefined && kept !== undefined,
    retry: got.retry,
    reload,
    replace: got.replace,
  }
}
