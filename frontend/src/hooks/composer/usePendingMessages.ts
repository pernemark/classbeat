import { useCallback, useEffect, useState } from 'react'
import { listPending, type PendingMessage } from '../../api/pendingMessages'
import { failureOf, type ReadFailure } from '../../lib/readState'

/**
 * The class's stored chat messages (ADR 0038 section 8). Read when the page mounts, whenever
 * `version` changes (the page reloaded the class) and on `refresh()`, so a reopened tab finds the
 * message that was still pending. A failed read keeps what is shown; `failed` says the last read
 * failed, so a page that waits for the first read can offer another.
 *
 * `enabled` is an allowlist: nothing is read unless the caller knows `composer_flow` is on (the API
 * answers 409 `feature_off` otherwise, and the browser logs that as a console error). A caller whose
 * flag is still loading or unknown passes `false`.
 */
export function usePendingMessages(
  classId: string,
  version: unknown,
  enabled: boolean,
): {
  messages: PendingMessage[] | null
  failed: boolean
  /** Why the last read failed, and whether another is open. */
  failure: ReadFailure | null
  reading: boolean
  refresh: () => void
} {
  const [messages, setMessages] = useState<PendingMessage[] | null>(null)
  const [failure, setFailure] = useState<ReadFailure | null>(null)
  const [reading, setReading] = useState(false)
  const [round, setRound] = useState(0)
  const refresh = useCallback(() => {
    setReading(true)
    setRound((n) => n + 1)
  }, [])
  useEffect(() => {
    if (!enabled) return
    const abort = new AbortController()
    listPending(classId, abort.signal).then(
      (found) => {
        if (abort.signal.aborted) return
        setMessages(found)
        setFailure(null)
        setReading(false)
      },
      (error: unknown) => {
        if (abort.signal.aborted) return
        setFailure(failureOf(error))
        setReading(false)
      },
    )
    return () => {
      abort.abort()
    }
  }, [classId, version, round, enabled])
  return { messages, failed: failure !== null, failure, reading, refresh }
}
