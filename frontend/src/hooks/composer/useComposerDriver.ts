import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import { saveExactly } from '../../api/approveAndSave'
import { classReasonText } from '../../api/classMessages'
import type { ClassSummary } from '../../api/classes'
import { getConnections } from '../../api/connections'
import { fillSongs } from '../../api/fillSongs'
import { submitPending, type PendingMessage } from '../../api/pendingMessages'
import { nextStep, stepKey, type DriverStep } from '../../lib/composer/driver'
import type { MusicGate } from '../../lib/composer/musicGate'
import { SKETCH } from '../../lib/composer/workspaceKind'
import { failureOf, type ReadFailure } from '../../lib/readState'

/** A read a step needed before it could ask for anything: nothing was sent, so running the step again is safe. */
class StepUnread extends Error {}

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
 * failed save shows its error with the ordinary Save button. One that stopped at a read (`unread`)
 * is run again when the user says so.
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
  /** The class was begun without MOWL: `music` is `ready` only after the user's press, and the server is told so. */
  press?: boolean
}): { error: string | null; unread: UnreadStep | null } {
  const [error, setError] = useState<string | null>(null)
  const [unread, setUnread] = useState<{ at: string; step: Omit<UnreadStep, 'onRetry'> } | null>(null)
  const [round, setRound] = useState(0)
  const last = useRef<string>('')
  const reloadRef = useRef(reload)
  const changedRef = useRef(changed)
  const refreshRef = useRef(refreshMessages)
  useEffect(() => {
    reloadRef.current = reload
    changedRef.current = changed
    refreshRef.current = refreshMessages
  })

  const job = summary.openJob
  const running = job !== null && (job.state === 'queued' || job.state === 'running')
  const sketchCurrent = currentOrigin === SKETCH
  const fillStarted =
    summary.composer.fill !== null && summary.composer.fill.sketchRevisionId === summary.currentRevisionId
  const step: DriverStep =
    messages === null || paused
      ? { kind: 'none' }
      : nextStep({ running, sketchCurrent, fillStarted, savePending: summary.composer.savePending, messages, music })
  const key = stepKey(summary.id, step, summary.currentRevisionId)

  useEffect(() => {
    if (key === last.current) return
    last.current = key
    if (step.kind === 'none') return
    // A submit replaces the waiting list, so what the page holds is old before any read says so.
    const after = step.kind === 'submit' ? changedRef : reloadRef
    void run(summary.id, summary.currentRevisionId, step, press).then(
      (outcome) => {
        if (outcome === 'busy') {
          last.current = '' // the job is still running: the next reload tries again
          return
        }
        setError(null)
        setUnread(null)
        refreshRef.current()
        after.current()
      },
      (failure: unknown) => {
        if (failure instanceof StepUnread) {
          setError(null)
          setUnread({ at: key, step: { failure: failureOf(failure.cause), reading: false, message: classReasonText(failure.cause) } })
        } else {
          setError(classReasonText(failure))
          setUnread(null)
        }
        refreshRef.current()
        after.current()
      },
    )
    // `step` is a function of `key`: the effect runs once per state, and once more per retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round])
  const onRetry = () => {
    last.current = ''
    setUnread((was) => (was === null ? null : { ...was, step: { ...was.step, reading: true } }))
    setRound((n) => n + 1)
  }
  return { error, unread: unread !== null && unread.at === key ? { ...unread.step, onRetry } : null }
}

async function run(classId: string, current: string | null, step: DriverStep, press: boolean): Promise<'done' | 'busy'> {
  if (step.kind === 'fill') {
    if (current === null) return 'done'
    try {
      await fillSongs({ classId, sketchRevisionId: current, retry: false, press })
    } catch (error) {
      // `class_busy` is the one refusal the server does not store: try again at the next reload.
      if (error instanceof ApiError && error.reason === 'class_busy') return 'busy'
      // Any other refusal is stored on the class and shown there with Find songs again.
      if (error instanceof ApiError && error.status === 409) return 'done'
      throw error
    }
    return 'done'
  }
  if (step.kind === 'submit') {
    try {
      await submitPending(classId, step.messageId)
    } catch (error) {
      if (error instanceof ApiError && error.reason === 'class_busy') return 'busy'
      // Any other refusal left the message `failed` with its reason: the list shows it.
      if (error instanceof ApiError && error.status === 409) return 'done'
      throw error
    }
    return 'done'
  }
  if (step.kind === 'save') {
    const connections = await getConnections().catch((cause: unknown) => {
      throw new StepUnread('connections', { cause })
    })
    const mowl = connections.find((c) => c.provider === 'mowl' && c.status === 'connected')
    if (mowl === undefined) throw new ApiError(409, 'not_connected', null, undefined)
    await saveExactly({
      classId,
      revisionId: step.target.revisionId,
      contentHash: step.target.contentHash,
      jobId: step.target.jobId,
      mowlConnectionId: mowl.id,
    })
  }
  return 'done'
}
