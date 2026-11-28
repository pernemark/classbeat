import { useEffect, useRef } from 'react'
import { listPending, submitPending } from '../api/pendingMessages'
import { useComposerFlag } from './composer/useComposerFlag'

/**
 * Submits a change the instructor queued while the class was designing (`SteerPanel`, owner,
 * 2026-11-28) once the class has a version and no running job: the server makes it a revision of the
 * current version (ADR 0038 section 8). One submit per message id from this page; the server is
 * idempotent anyway (the same id makes the same job). A read or submit that fails is left alone:
 * the message stays pending and the next reload of the class tries again.
 *
 * The pending-message API needs `composer_flow` (409 `feature_off` without it), so nothing is read
 * until the flag is known to be on: loading, off and a failed flag read all count as off. The flag is
 * read only when there is something to submit to (a version and no job).
 */
export function useSubmitPending(classId: string, hasVersion: boolean, idle: boolean, onSubmitted: () => void): void {
  const tried = useRef(new Set<string>())
  const done = useRef(onSubmitted)
  useEffect(() => {
    done.current = onSubmitted
  }, [onSubmitted])
  const ready = hasVersion && idle
  const on = useComposerFlag(ready, false) === true
  useEffect(() => {
    if (!ready || !on) return
    const abort = new AbortController()
    listPending(classId, abort.signal).then(
      (messages) => {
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
      () => undefined, // the read failed: nothing queued to send
    )
    return () => {
      abort.abort()
    }
  }, [classId, ready, on])
}
