import { useCallback, useEffect, useRef, useState } from 'react'
import { classReasonText } from '../api/classMessages'
import { OutcomeUnknownError } from '../api/deadline'
import { listPending, submitPending } from '../api/pendingMessages'
import { isClassBusy } from '../api/songMessages'
import { nothingDone } from '../lib/nothingDone'
import { failureOf, type ReadFailure } from '../lib/readState'
import { useComposerFlag } from './composer/useComposerFlag'

export interface QueuedChange {
  /** Why the queue or the flag could not be read, or the change not be sent at all. */
  failure: ReadFailure | null
  /** The user asked for it again, and that is on its way. */
  reading: boolean
  /** The change was sent and there is no answer: it may have arrived. */
  unanswered: boolean
  /** What a refused send says; null for a read. */
  message: string | null
  retry: () => void
}

const IDLE: Omit<QueuedChange, 'retry'> = { failure: null, reading: false, unanswered: false, message: null }

/**
 * Submits a change the instructor queued while the class was designing (`SteerPanel`, owner,
 * 2026-11-28) once the class has a version and no running job: the server makes it a revision of the
 * current version (ADR 0038 section 8). One submit per message id from this page; the server is
 * idempotent anyway (the same id makes the same job). A submit that is refused is left alone: the
 * reload that follows shows what the message became. One refused because a job is at work still waits: it is
 * sent once that job has ended. That one, one with no answer (the reload shows whether it made a job), one that
 * could not be sent and a read of the queue that brings nothing are returned, so the page can offer them
 * again: nothing else would while the page stays open and shows no job.
 *
 * The pending-message API needs `composer_flow` (409 `feature_off` without it), so nothing is read
 * until the flag is known to be on. A flag that could not be read is not off: a change may be waiting,
 * so it is returned as the failure and `retry` reads the flag, then the queue. The flag is read only
 * when there is something to submit to (a version and no job).
 */
export function useSubmitPending(classId: string, hasVersion: boolean, idle: boolean, onSubmitted: () => void): QueuedChange {
  const tried = useRef(new Set<string>())
  const done = useRef(onSubmitted)
  useEffect(() => {
    done.current = onSubmitted
  }, [onSubmitted])
  const [now, setNow] = useState(IDLE)
  const [round, setRound] = useState(0)
  const sends = useRef(0)
  const retryQueue = useCallback(() => {
    setNow((was) => ({ ...was, reading: true }))
    setRound((n) => n + 1)
  }, [])
  const ready = hasVersion && idle
  const { flag, failure: flagFailure, reading: flagReading, retry: retryFlag } = useComposerFlag(ready)
  const on = flag === 'on'
  // What was said is over with the state it was said in: the next version, or the job's end, reads both again.
  const [wasReady, setWasReady] = useState(ready)
  if (wasReady !== ready) {
    setWasReady(ready)
    setNow(IDLE)
  }
  useEffect(() => {
    if (!ready || !on) return
    const abort = new AbortController()
    listPending(classId, abort.signal).then(
      (messages) => {
        if (abort.signal.aborted) return
        const next = messages.find((m) => m.status === 'pending' && !tried.current.has(m.messageId))
        if (next === undefined) {
          setNow(IDLE)
          if (round > 0) done.current() // asked again, and it had arrived: the page shows what it started
          return
        }
        tried.current.add(next.messageId)
        const mine = ++sends.current
        const settle = (found: Partial<typeof IDLE> = {}) => {
          // Only what is to be offered again may be sent again.
          if (found.unanswered === true || found.message !== undefined) tried.current.delete(next.messageId)
          if (!abort.signal.aborted) setNow({ ...IDLE, ...found })
          done.current()
        }
        const doubt = () => {
          if (mine === sends.current) settle({ unanswered: true }) // else it was sent again since
        }
        submitPending(classId, next.messageId, (late) => {
          if (late) doubt()
        }).then(
          () => {
            settle()
          },
          (error: unknown) => {
            if (error instanceof OutcomeUnknownError) doubt()
            else if (nothingDone(error) || isClassBusy(error)) settle({ failure: failureOf(error), message: classReasonText(error) })
            else settle() // refused: the list says what it became
          },
        )
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setNow({ ...IDLE, failure: failureOf(error) })
      },
    )
    return () => {
      abort.abort()
    }
  }, [classId, ready, on, round])
  if (ready && flagFailure !== null) return { ...IDLE, failure: flagFailure, reading: flagReading, retry: retryFlag }
  return { ...now, retry: retryQueue }
}
