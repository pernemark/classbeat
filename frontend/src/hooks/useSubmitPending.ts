import { useCallback, useEffect, useRef, useState } from 'react'
import { listPending, submitPending } from '../api/pendingMessages'
import { failureOf, type ReadFailure } from '../lib/readState'
import { useComposerFlag } from './composer/useComposerFlag'

/**
 * Submits a change the instructor queued while the class was designing (`SteerPanel`, owner,
 * 2026-11-28) once the class has a version and no running job: the server makes it a revision of the
 * current version (ADR 0038 section 8). One submit per message id from this page; the server is
 * idempotent anyway (the same id makes the same job). A submit that fails is left alone: the
 * reload that follows shows what the message became. A read of the queue that brings nothing is
 * returned, so the page can offer it again: nothing else would read it while the page stays open.
 *
 * The pending-message API needs `composer_flow` (409 `feature_off` without it), so nothing is read
 * until the flag is known to be on. A flag that could not be read is not off: a change may be waiting,
 * so it is returned as the failure and `retry` reads the flag, then the queue. The flag is read only
 * when there is something to submit to (a version and no job).
 */
export function useSubmitPending(classId: string, hasVersion: boolean, idle: boolean, onSubmitted: () => void): { failure: ReadFailure | null; reading: boolean; retry: () => void } {
  const tried = useRef(new Set<string>())
  const done = useRef(onSubmitted)
  useEffect(() => {
    done.current = onSubmitted
  }, [onSubmitted])
  const [read, setRead] = useState<{ failure: ReadFailure | null; reading: boolean }>({ failure: null, reading: false })
  const [round, setRound] = useState(0)
  const retryQueue = useCallback(() => {
    setRead((was) => ({ ...was, reading: true }))
    setRound((n) => n + 1)
  }, [])
  const ready = hasVersion && idle
  const { flag, failure: flagFailure, reading: flagReading, retry: retryFlag } = useComposerFlag(ready)
  const on = flag === 'on'
  useEffect(() => {
    if (!ready || !on) return
    const abort = new AbortController()
    listPending(classId, abort.signal).then(
      (messages) => {
        if (abort.signal.aborted) return
        setRead({ failure: null, reading: false })
        const next = messages.find((m) => m.status === 'pending' && !tried.current.has(m.messageId))
        if (next === undefined || abort.signal.aborted) return
        tried.current.add(next.messageId)
        submitPending(classId, next.messageId).then(
          () => {
            done.current()
          },
          () => {
            done.current() // refused or busy: the list says what it became
          },
        )
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setRead({ failure: failureOf(error), reading: false })
      },
    )
    return () => {
      abort.abort()
    }
  }, [classId, ready, on, round])
  // While there is nothing to submit to, the next version or the job's end reads both again.
  if (ready && flagFailure !== null) return { failure: flagFailure, reading: flagReading, retry: retryFlag }
  return { ...read, retry: retryQueue }
}
