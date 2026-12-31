import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import {
  getClass,
  getRevision,
  listMessages,
  listRevisions,
  type ClassMessage,
  type ClassSummary,
  type Revision,
  type RevisionSummary,
} from '../api/classes'
import { failureOf, type ReadFailure } from '../lib/readState'

export interface ClassData {
  summary: ClassSummary
  revisions: RevisionSummary[]
  messages: ClassMessage[]
}

export type ClassState =
  | { status: 'loading' }
  | { status: 'not_found' }
  // ADR 0039: the class's first creation failed and the empty class was removed; the ended job says why.
  | { status: 'discarded'; jobId: string }
  | { status: 'failed'; failure: ReadFailure; reading: boolean }
  // `failure`: the last reload brought nothing, so `data` is what was read before it.
  // `asOf` numbers the read that brought `data`: a later read has a higher number, whatever order they answer in.
  | { status: 'ready'; data: ClassData; asOf: number; failure: ReadFailure | null; reading: boolean }

export type RevisionState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'failed'; failure: ReadFailure; reading: boolean; retry: () => void }
  | { status: 'ready'; revision: Revision }

// A read the server turned away for now (429, 503 `busy`) is asked again by itself, after the wait it names:
// otherwise a job's end leaves the page at "Try again", and the automatic save waits for that press.
const RETRIES = 3
const LONGEST_WAIT_SECONDS = 120

/** Milliseconds to wait before reading again by itself, or null: then only the user's "Try again" does. */
function retryInMs(error: unknown): number | null {
  if (!(error instanceof ApiError) || (error.status !== 429 && error.status !== 503)) return null
  const seconds = error.retryAfter
  return seconds === null || seconds > LONGEST_WAIT_SECONDS ? null : seconds * 1000
}

/** The ended job of a class its failed first creation discarded (a 404 `class_discarded`), or null. */
export function discardedJobId(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 404 || error.reason !== 'class_discarded') return null
  const detail = (error.body as { detail?: { job_id?: unknown } } | undefined)?.detail
  return typeof detail?.job_id === 'string' ? detail.job_id : null
}

/**
 * Loads one class with its revisions and conversation. `reload` reads all three again and keeps
 * showing the old data meanwhile and, with `failure`, when it brings nothing: a job may have ended, and
 * then nothing else would read the class. Only the newest read may set the state, so a slow answer never
 * replaces a newer one. A foreign or unknown id is the same `not_found`; the user's own class that a
 * failed first creation removed is `discarded`, with that job. A read that was turned away for now is
 * repeated by itself (`retryInMs`), at most `RETRIES` times in a row.
 *
 * `changed` is a reload after something may have changed the class on the server; `behind` is true from
 * then until a read that started after it has answered, so nobody acts on the class as it was before.
 */
export function useClassData(classId: string): { state: ClassState; reload: () => void; changed: () => void; behind: boolean } {
  const [state, setState] = useState<ClassState>({ status: 'loading' })
  const [round, setRound] = useState(0)
  const reads = useRef(0)
  const retried = useRef(0)
  const [needed, setNeeded] = useState(0)
  const reload = useCallback(() => {
    setState((was) => (was.status === 'failed' || (was.status === 'ready' && was.failure !== null) ? { ...was, reading: true } : was))
    setRound((n) => n + 1)
  }, [])
  const changed = useCallback(() => {
    setNeeded(reads.current)
    reload()
  }, [reload])

  useEffect(() => {
    const abort = new AbortController()
    const asOf = ++reads.current
    const { signal } = abort
    let again: ReturnType<typeof setTimeout> | undefined
    void (async () => {
      try {
        // The class's own answer first, so its 404 is the one seen, and the revisions and
        // conversation after it, never beside it: a job that ends between the reads must leave the
        // summary older than the conversation (the page then still watches the job and reloads), not
        // newer (no open job to watch, and a request shown unanswered for good, #1519).
        const summary = await getClass(classId, signal)
        const [revisions, messages] = await Promise.all([
          listRevisions(classId, signal),
          listMessages(classId, signal),
        ])
        if (signal.aborted) return
        retried.current = 0
        setState({ status: 'ready', data: { summary, revisions, messages }, asOf, failure: null, reading: false })
      } catch (error) {
        if (signal.aborted) return
        const jobId = discardedJobId(error)
        const wait = retryInMs(error)
        if (wait !== null && retried.current < RETRIES) {
          retried.current += 1
          again = setTimeout(reload, wait)
        }
        setState(
          jobId !== null
            ? { status: 'discarded', jobId }
            : error instanceof ApiError && error.status === 404
            ? { status: 'not_found' }
            : // Keep what is shown on a failed reload; the first load has nothing to keep.
              (previous) => ({ ...(previous.status === 'ready' ? previous : { status: 'failed' }), failure: failureOf(error), reading: false }),
        )
      }
    })()
    return () => {
      abort.abort()
      clearTimeout(again)
    }
  }, [classId, round, reload])

  return { state, reload, changed, behind: state.status === 'ready' && state.asOf <= needed }
}

/** The revision to show, by id. Revisions never change, so one read per id is kept. */
export function useRevision(classId: string, revisionId: string | null): RevisionState {
  const [results, setResults] = useState<Record<string, RevisionState>>({})
  const requested = useRef(new Set<string>())
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (revisionId === null || requested.current.has(revisionId)) return
    requested.current.add(revisionId)
    const finish = (result: RevisionState) => {
      setResults((previous) => ({ ...previous, [revisionId]: result }))
    }
    getRevision(classId, revisionId).then(
      (revision) => {
        finish({ status: 'ready', revision })
      },
      (error: unknown) => {
        requested.current.delete(revisionId) // a later visit may read it again
        const retry = () => {
          setResults((previous) => {
            const was = previous[revisionId]
            return was?.status === 'failed' ? { ...previous, [revisionId]: { ...was, reading: true } } : previous
          })
          setAttempt((n) => n + 1)
        }
        finish({ status: 'failed', failure: failureOf(error), reading: false, retry })
      },
    )
  }, [classId, revisionId, attempt])

  if (revisionId === null) return { status: 'none' }
  return results[revisionId] ?? { status: 'loading' }
}
