import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import { saveExactly } from '../../api/approveAndSave'
import { classReasonText } from '../../api/classMessages'
import type { ClassSummary } from '../../api/classes'
import { getConnections } from '../../api/connections'
import { OutcomeUnknownError, type Listener } from '../../api/deadline'
import { fillSongs } from '../../api/fillSongs'
import { EndedStartError } from '../../api/keyedStart'
import { submitPending, type PendingMessage } from '../../api/pendingMessages'
import { isClassBusy } from '../../api/songMessages'
import { nextStep, stepKey, type DriverStep } from '../../lib/composer/driver'
import type { MusicGate } from '../../lib/composer/musicGate'
import { SKETCH } from '../../lib/composer/workspaceKind'
import { nothingDone } from '../../lib/nothingDone'
import { failureOf, type ReadFailure } from '../../lib/readState'

/**
 * How long a step refused as busy waits before the class is read and the step sent once more. The job that is in
 * the way needs a moment, and a class that goes on by itself meanwhile costs no reads: they are limited per minute.
 */
export const BUSY_WAIT_MS = 2_000

/** A read a step needed before it could ask for anything: nothing was sent, so running the step again is safe. */
class StepUnread extends Error {}

/** A step that was sent and got no answer: it may have been done, and running it again does no harm. */
export interface UnansweredStep {
  kind: 'fill' | 'submit' | 'save'
  /** It is being sent again. */
  sending: boolean
  onRetry: () => void
}

/** For `ReadFailed`: the page still says "Saving…" and has no Save button, so this is the way on. */
export interface UnreadStep {
  failure: ReadFailure
  reading: boolean
  onRetry: () => void
  message: string
}

/**
 * The web's one driver (ADR 0038 section 8): `nextStep` decides, this runs it, once per state.
 * Every call is idempotent on the server (the fill by the sketch's key, the submit by the message
 * id, the save by the phase-2 job id), so a closed tab, a second tab or a reload only repeats an
 * answer; the state is read from the class, never remembered here. A step that failed is not run
 * again for the same state: the fill's refusal is stored on the class for Find songs again, and a
 * failed save shows its error with the ordinary Save button. One that stopped before it did anything
 * (`unread`) is run again when the user says so. So is one with no answer (`unanswered`), but first the class
 * is read: when that shows what the step did, there is another step, and nothing is said. One refused because
 * a job is at work waits a moment, then the class is read: it shows that job, or (it ended meanwhile) the step is
 * run once more by itself, and after that when the user says so.
 */
export function useComposerDriver({
  summary,
  currentOrigin,
  messages,
  music,
  reload,
  refreshMessages,
  changed = reload,
  paused = false,
  messagesHeld = false,
  press = false,
}: {
  summary: ClassSummary
  currentOrigin: string | null
  /** `null` until the stored messages are read: the driver waits, so a pending one goes first. */
  messages: readonly PendingMessage[] | null
  /** What the song search waits for: the fill starts only when it is `ready` (the question, Spotify, the consent). */
  music: MusicGate
  reload: () => void
  refreshMessages: () => void
  /** The reload after a step that may have replaced the waiting list (a submitted message). */
  changed?: () => void
  /** The operator has turned the composer off: no step is started (the server would answer `feature_off`). */
  paused?: boolean
  /** The user's plan does not cover the composer now: a pending message is not submitted (`nextStep`). */
  messagesHeld?: boolean
  /** The class was begun without MOWL: `music` is `ready` only after the user's press, and the server is told so. */
  press?: boolean
}): { error: string | null; unread: UnreadStep | null; unanswered: UnansweredStep | null } {
  const [error, setError] = useState<string | null>(null)
  const [unread, setUnread] = useState<{ at: string; step: Omit<UnreadStep, 'onRetry'> } | null>(null)
  const [unanswered, setUnanswered] = useState<{ at: string; step: Omit<UnansweredStep, 'onRetry'> } | null>(null)
  const [round, setRound] = useState(0)
  const runs = useRef(0)
  /** The step that was last refused as busy. */
  const busy = useRef('')
  const wait = useRef<number | undefined>(undefined)
  const last = useRef<string>('')
  const reloadRef = useRef(reload)
  const changedRef = useRef(changed)
  const refreshRef = useRef(refreshMessages)
  useEffect(() => {
    reloadRef.current = reload
    changedRef.current = changed
    refreshRef.current = refreshMessages
  })
  useEffect(
    () => () => {
      window.clearTimeout(wait.current)
    },
    [],
  )

  const job = summary.openJob
  const running = job !== null && (job.state === 'queued' || job.state === 'running')
  const sketchCurrent = currentOrigin === SKETCH
  const fillStarted =
    summary.composer.fill !== null && summary.composer.fill.sketchRevisionId === summary.currentRevisionId
  const step: DriverStep =
    messages === null || paused
      ? { kind: 'none' }
      : nextStep({ running, sketchCurrent, fillStarted, savePending: summary.composer.savePending, messages, messagesHeld, music })
  const key = stepKey(summary.id, step, summary.currentRevisionId)

  useEffect(() => {
    if (key === last.current) return
    last.current = key
    window.clearTimeout(wait.current) // the class has gone on: what was refused is not sent again for it
    if (key !== busy.current) busy.current = ''
    if (step.kind === 'none') return
    // A submit replaces the waiting list, so what the page holds is old before any read says so.
    const after = step.kind === 'submit' ? changedRef : reloadRef
    const mine = ++runs.current
    const { kind } = step
    const settle = (found: { error?: string; unread?: Omit<UnreadStep, 'onRetry'>; unanswered?: true } = {}) => {
      setError(found.error ?? null)
      // An answer clears what was said of its own state only: another step may have been run since.
      setUnread((was) => (found.unread !== undefined ? { at: key, step: found.unread } : was?.at === key ? null : was))
      setUnanswered((was) => (found.unanswered === true ? { at: key, step: { kind, sending: false } } : was?.at === key ? null : was))
      refreshRef.current()
      after.current()
    }
    // Only of the newest run, and of the state it was run for: else the page knows better already.
    const doubt = () => {
      if (mine === runs.current && key === last.current) settle({ unanswered: true })
    }
    const listener: Listener = (late) => {
      if (late) doubt()
    }
    void run(summary.id, summary.currentRevisionId, step, press, listener).then(
      () => {
        settle()
      },
      (failure: unknown) => {
        if (failure instanceof OutcomeUnknownError) {
          doubt()
          return
        }
        if (isClassBusy(failure) && busy.current !== key && last.current === key) {
          busy.current = key
          wait.current = window.setTimeout(() => {
            last.current = '' // the next read of the class runs it again, or shows the job and waits for its end
            settle()
          }, BUSY_WAIT_MS)
          return
        }
        const cause = failure instanceof StepUnread ? failure.cause : failure
        if (failure instanceof StepUnread || nothingDone(failure) || isClassBusy(failure)) settle({ unread: { failure: failureOf(cause), reading: false, message: classReasonText(cause) } })
        else settle({ error: classReasonText(failure) })
      },
    )
    // `step` is a function of `key`: the effect runs once per state, and once more per retry. A new read of the
    // class (`summary`) runs it only after a refusal as busy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round, summary])
  const onRetry = () => {
    last.current = ''
    setUnread((was) => (was === null ? null : { ...was, step: { ...was.step, reading: true } }))
    setUnanswered((was) => (was === null ? null : { ...was, step: { ...was.step, sending: true } }))
    setRound((n) => n + 1)
  }
  return {
    error,
    unread: unread !== null && unread.at === key ? { ...unread.step, onRetry } : null,
    unanswered: unanswered !== null && unanswered.at === key ? { ...unanswered.step, onRetry } : null,
  }
}

/** The server decided against the step and keeps why: running it again would only bring the same. */
const isDecided = (error: unknown) => error instanceof ApiError && error.status === 409 && !isClassBusy(error)

async function run(classId: string, current: string | null, step: DriverStep, press: boolean, listener: Listener): Promise<void> {
  if (step.kind === 'fill') {
    if (current === null) return
    try {
      await fillSongs({ classId, sketchRevisionId: current, retry: false, press }, listener)
    } catch (error) {
      // A refusal is stored on the class and shown there with Find songs again; only `class_busy` is not.
      if (!isDecided(error)) throw error
    }
    return
  }
  if (step.kind === 'submit') {
    try {
      await submitPending(classId, step.messageId, listener)
    } catch (error) {
      // A refusal left the message `failed` with its reason, and the list shows it; `class_busy` leaves it pending.
      if (!isDecided(error)) throw error
    }
    return
  }
  if (step.kind === 'save') {
    const connections = await getConnections().catch((cause: unknown) => {
      throw new StepUnread('connections', { cause })
    })
    const mowl = connections.find((c) => c.provider === 'mowl' && c.status === 'connected')
    if (mowl === undefined) throw new ApiError(409, 'not_connected', null, undefined)
    try {
      await saveExactly({ classId, ...step.target, mowlConnectionId: mowl.id }, listener)
    } catch (error) {
      if (!(error instanceof EndedStartError)) throw error // an earlier run's save, over by now: the class says how it ended
    }
  }
}
