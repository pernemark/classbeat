import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { readJobEvents, type JobEvent } from '../api/jobEvents'
import { getJob, isTerminal, isWorking, type Job } from '../api/jobs'
import { slowPollGate } from '../lib/readState'
import { foldMarks, NO_MARKS, type SongMarks } from '../lib/songMarks_calc'

/** What the Designing page shows, folded from the job's events (ADR 0005 section 6). */
export interface Progress {
  stage: string | null
  toolCalls: number
  attempt: number
  /** The category of a scheduled retry, until the next attempt starts. */
  retry: string | null
  /** State of the newest external operation event (the playlist attach). */
  operation: string | null
  cancelRequested: boolean
  /** The newest event about it says that the job does not work now: it is over or waits for approval. */
  over: boolean
  /**
   * The job went back to the queue because every mix-analysis slot was taken (`requeued` with the
   * reason `analysis_slot`, #572). Cleared when a worker claims it again.
   */
  waitingForSlot: boolean
  /** When the first attempt was claimed (ms since the epoch, the server's clock), or null. */
  startedAt: number | null
  /** When each stage started, in order (ms, the server's clock): the page shows step times and an estimate. */
  stageStarts: readonly { stage: string; at: number | null }[]
  /** The tools the current stage has called, by name, with how often (reset at each stage). */
  stageTools: Readonly<Record<string, number>>
  /** The songs that are ready while they are found (`song_timed`, #1665). */
  songs: SongMarks
}

/** The server's time of an event (`at`, ISO 8601), or null when it has none. */
function eventTime(payload: Record<string, unknown>): number | null {
  if (typeof payload.at !== 'string') return null
  const ms = Date.parse(payload.at)
  return Number.isNaN(ms) ? null : ms
}

const INITIAL: Progress = {
  stage: null,
  toolCalls: 0,
  attempt: 0,
  retry: null,
  operation: null,
  cancelRequested: false,
  over: false,
  waitingForSlot: false,
  startedAt: null,
  stageStarts: [],
  stageTools: {},
  songs: NO_MARKS,
}

/**
 * A stage that starts again (a retried attempt) keeps its first start, so the time of the earlier
 * attempt is not lost, and the steps recorded after it are dropped: they start again in order.
 */
export function startStage(
  starts: Progress['stageStarts'],
  stage: string,
  at: number | null,
): Progress['stageStarts'] {
  const seen = starts.findIndex((s) => s.stage === stage)
  return seen < 0 ? [...starts, { stage, at }] : starts.slice(0, seen + 1)
}

const ENDS: readonly string[] = ['waiting_for_approval', 'completed', 'failed', 'cancelled', 'expired']
const WORKS: readonly string[] = ['queued', 'approved', 'claimed', 'requeued', 'retry_scheduled']

export function foldEvent(progress: Progress, event: JobEvent): Progress {
  const songs = foldMarks(progress.songs, event)
  const over = ENDS.includes(event.kind) || (progress.over && !WORKS.includes(event.kind))
  const next = foldStep(progress, event)
  return songs === progress.songs && over === progress.over ? next : { ...next, songs, over }
}

function foldStep(progress: Progress, event: JobEvent): Progress {
  const { payload } = event
  switch (event.kind) {
    case 'claimed':
      return {
        ...progress,
        retry: null,
        waitingForSlot: false,
        attempt: typeof payload.attempt === 'number' ? payload.attempt : progress.attempt,
        startedAt: progress.startedAt ?? eventTime(payload),
      }
    case 'stage_started': {
      const stage = typeof payload.stage === 'string' ? payload.stage : null
      return {
        ...progress,
        stage: stage ?? progress.stage,
        stageStarts: stage === null ? progress.stageStarts : startStage(progress.stageStarts, stage, eventTime(payload)),
        stageTools: stage === null ? progress.stageTools : {},
      }
    }
    case 'tool_called': {
      const tool = typeof payload.tool === 'string' ? payload.tool : null
      const stageTools = tool === null ? progress.stageTools : { ...progress.stageTools, [tool]: (progress.stageTools[tool] ?? 0) + 1 }
      return { ...progress, toolCalls: progress.toolCalls + 1, stageTools }
    }
    case 'retry_scheduled':
      return { ...progress, retry: typeof payload.category === 'string' ? payload.category : '' }
    case 'external_operation':
      return { ...progress, operation: typeof payload.state === 'string' ? payload.state : null }
    case 'requeued':
      return { ...progress, waitingForSlot: payload.reason === 'analysis_slot' }
    case 'cancel_requested':
      return { ...progress, cancelRequested: true }
    default:
      return progress
  }
}

const MIN_WAIT_MS = 1000
/** The least pause before a stream is opened again, so a stream that keeps ending cannot spin. */
const RECONNECT_FLOOR_MS = 250
const MAX_WAIT_MS = 10000

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

export interface JobProgress {
  job: Job | null
  progress: Progress
  /** `not_found` for an unknown or foreign id, `failed` when the job cannot be read. */
  problem: 'not_found' | 'signed_out' | 'failed' | null
  /** Replaces the shown job (after the page cancelled it, say), unless it is already over. */
  setJob: (job: Job) => void
  /** Follows the job again after it left a waiting state (the approval was accepted). */
  follow: () => void
}

/**
 * Follows one job: reads its state, streams its events from the last one seen, and when a stream
 * ends reads the state again before it opens another. It stops for good once the job is over, on
 * an event that ends the stream (so no reconnect after a terminal event, #116) and when the page
 * unmounts. A broken stream is retried with a growing pause; the job state is the truth.
 */
export function useJobProgress(jobId: string): JobProgress {
  const [job, setJobState] = useState<Job | null>(null)
  const [problem, setProblem] = useState<JobProgress['problem']>(null)
  const [progress, dispatch] = useReducer(foldEvent, INITIAL)
  const [round, setRound] = useState(0)
  // The newest event seen survives a restart, so no event is folded twice.
  const seen = useRef(0)

  useEffect(() => {
    const abort = new AbortController()
    const { signal } = abort
    void (async () => {
      let after = seen.current
      let wait = MIN_WAIT_MS
      // One unanswered read of a job that is already shown is only a slow one.
      const slow = slowPollGate()
      while (!signal.aborted) {
        let current: Job
        try {
          current = await getJob(jobId, signal)
        } catch (error) {
          if (signal.aborted) return
          if (error instanceof ApiError && error.status === 404) {
            setProblem('not_found')
            return
          }
          if (error instanceof ApiError && error.status === 401) {
            setProblem('signed_out')
            return
          }
          if (!slow.tolerate(error)) setProblem('failed')
          await pause(wait, signal)
          wait = Math.min(wait * 2, MAX_WAIT_MS)
          continue
        }
        slow.answered()
        setProblem(null)
        // A stop that was accepted is never taken back: an answer from before it says nothing about it.
        setJobState((previous) => (previous?.cancelRequested === true && isWorking(current) ? { ...current, cancelRequested: true } : current))
        if (isTerminal(current.state) || current.state === 'waiting_for_approval') return
        let received = 0
        let ended: boolean
        try {
          ended = await readJobEvents(jobId, after, signal, (event) => {
            after = event.seq
            seen.current = event.seq
            received += 1
            dispatch(event)
          })
        } catch (error) {
          if (signal.aborted) return
          if (error instanceof ApiError && error.status === 404) {
            setProblem('not_found')
            return
          }
          if (error instanceof ApiError && error.status === 401) {
            setProblem('signed_out')
            return
          }
          // A 429 or a dropped connection: wait, then read the state and try again.
          const hint = error instanceof ApiError && error.retryAfter !== null ? error.retryAfter * 1000 : 0
          await pause(Math.max(wait, hint), signal)
          wait = Math.min(wait * 2, MAX_WAIT_MS)
          continue
        }
        if (ended) continue // the job is over or waits: read its state, no new stream
        if (received > 0) {
          wait = MIN_WAIT_MS
          await pause(RECONNECT_FLOOR_MS, signal)
        } else {
          await pause(wait, signal)
          wait = Math.min(wait * 2, MAX_WAIT_MS)
        }
      }
    })()
    return () => {
      abort.abort()
    }
  }, [jobId, round])

  // A late answer (the stop, say) never replaces a state the stream already settled. A job that waits
  // works again only once it is approved, so an older answer cannot take it out of the wait: nothing
  // would follow it any more.
  const setJob = useCallback((next: Job) => {
    setJobState((previous) => {
      if (previous === null) return next
      if (isTerminal(previous.state)) return previous
      const older = previous.state === 'waiting_for_approval' && isWorking(next) && next.approvedAt === null
      return older ? previous : next
    })
  }, [])

  const follow = useCallback(() => {
    setRound((n) => n + 1)
  }, [])

  return { job, progress, problem, setJob, follow }
}
