import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { getClass, type ClassSummary } from '../api/classes'
import { OutcomeUnknownError, SupersededError, untilLate, type Listener } from '../api/deadline'
import { designFromInterpretation, getInterpretation, rereadClass, type RereadBody } from '../api/interpret'
import type { InterpretationItem } from '../api/interpretationItems'
import { getJob } from '../api/jobs'
import { NO_EXTRAS, type ReadingExtras } from '../api/readingExtras'
import { heldNeed, type Need } from '../lib/planUpgrade'
import { recallRequest } from '../lib/startRequest'
import { slowPollGate } from '../lib/readState'
import { usePageLeft } from './usePageLeft'

export type HandoffPhase = 'idle' | 'reading' | 'confirm' | 'choose' | 'starting' | 'refused' | 'failed' | 'error'

/** What the confirm screen does with the reading it shows (#1538). */
export interface Confirmation {
  /** The reading the questions belong to: the re-read and the hand-off name it, so a stale tab is refused. */
  interpretJobId: string
  /** "Design this class": agrees to the reading as it is; only then is anything designed or fetched. */
  onDesign: () => void
  /** "Update the reading": answers that change it read the request again (no class credit); resolves with the refusal, null when the new reading is on its way. `refused` hears of a refusal that comes after it resolved with no answer. */
  onReread: (body: RereadBody, refused: (error: unknown) => void) => Promise<unknown>
  /** The last re-read ended without a new reading: the earlier one is kept. */
  rereadFailed: boolean
}

export interface Handoff {
  phase: HandoffPhase
  /** How the request was read, once the reading is stored (also after a refusal); null before. */
  items: InterpretationItem[] | null
  /** The composer's pinned songs and questions (ADR 0038 section 3); empty for any other class. */
  extras: ReadingExtras
  /** The `interpret_request` job that read the request: the class's first message belongs to it. */
  interpretJobId: string | null
  /** The stored refusal's reason code (`not_connected`, say); null when none or not coded. */
  refusal: string | null
  /** In phase `error`: the design was asked for and there was no answer, so it may have started. */
  unanswered?: boolean
  /** Set in phase `choose`: what the reading asked for that the plan does not allow. */
  held: Need | null
  /** "Design within my plan": sends the design hand-off the reading held back. */
  designWithinPlan: () => void
  /** Set in phase `confirm` only: what the reading's questions do (see `Confirmation`). */
  confirmation: Confirmation | null
  /** Asks again, after an `error`. */
  retry: () => void
}

const POLL_MS = 2000
/** Reads after a re-read job completed that still do not show its reading, before the latest reading is shown as it stands. */
export const MAX_COMPLETED_MISSES = 3

/** The job that reads the class again, or the newer reading it already stored; null when there is neither. */
async function rereadOf(classId: string, before: string): Promise<string | null> {
  const { openJob } = await getClass(classId)
  if (openJob?.kind === 'interpret_request') return openJob.id
  const { interpretJobId } = await getInterpretation(classId)
  return interpretJobId === before ? null : interpretJobId
}

/**
 * The web-side hand-off of a class started from the free-text start screen (ADR 0029 section 5;
 * MA2 opened it, MA3 draws it in the workspace). It runs only for a class with no version that is
 * not being designed: while the `interpret_request` job runs it waits and reloads the class; once
 * the reading is stored it **waits for the instructor** (phase `confirm`, #1538: nothing is
 * designed or fetched until they agree, and a reopened tab waits again). `confirm()` then asks the
 * server to design from the reading they saw (`design-from-interpretation` with its
 * `interpret_job_id`, idempotent, so a reopened tab gets the same job) and reloads, so the class
 * then shows its designing state in place. `reread()` sends answers that change the reading and
 * waits for the new one. A stored refusal is answered again until the instructor acts.
 */
export function useHandoff(summary: ClassSummary, reload: () => void): Handoff {
  const classId = summary.id
  // Only a class with no version whose open job, if any, is the reading: a design in progress is shown as such.
  const active =
    summary.currentRevisionId === null &&
    (summary.openJob === null || summary.openJob.kind === 'interpret_request')
  const interpreting = summary.openJob !== null
  const [phase, setPhase] = useState<HandoffPhase>('idle')
  const [items, setItems] = useState<InterpretationItem[] | null>(null)
  const [extras, setExtras] = useState<ReadingExtras>(NO_EXTRAS)
  const [interpretJobId, setInterpretJobId] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [unanswered, setUnanswered] = useState(false)
  const [round, setRound] = useState(0)
  const [held, setHeld] = useState<Need | null>(null)
  const [rereadFailed, setRereadFailed] = useState(false)
  // The reading the instructor agreed to: the one on screen when they clicked (this tab only: a reopened
  // tab waits again). The hand-off names it, never a reading fetched since; another one stored since
  // (a re-read from another tab) is shown for confirmation again.
  const confirmed = useRef<string | null>(null)
  // Set when the instructor chose "design within my plan": the hand-off is then sent as usual.
  const chose = useRef(false)
  // The job of a re-read whose reading is awaited; the reading shown stays the old one until it is stored.
  const rereadJob = useRef<string | null>(null)
  // Reads that found the re-read job completed but its reading not yet shown (bounded: see `MAX_COMPLETED_MISSES`).
  const completedMisses = useRef(0)
  // Which re-read is the last one asked for: once the instructor went on, an older one's answer changes nothing.
  const rereads = useRef(0)
  // Read inside the polling loop: the page reloads the class while it waits, and the loop must not restart.
  const stillReading = useRef(interpreting)
  const reloadRef = useRef(reload)
  const leaving = usePageLeft()
  useEffect(() => {
    stillReading.current = interpreting
    reloadRef.current = reload
  }, [interpreting, reload])

  useEffect(() => {
    if (!active) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const slow = slowPollGate()
    let lost = false
    // Kept back when the page was left, not when only this effect runs again: the instructor still wants it.
    const left = leaving()
    const still = () => {
      if (left()) throw new SupersededError()
    }
    const step = async () => {
      try {
        const found = await getInterpretation(classId, abort.signal)
        if (abort.signal.aborted) return
        slow.answered()
        if (rereadJob.current !== null && found.interpretJobId === rereadJob.current) rereadJob.current = null
        let waiting = stillReading.current // a reopened tab while a re-read runs: the old reading is about to be replaced
        if (rereadJob.current !== null) {
          // The new reading is not stored yet: the old one is not shown (its questions are no longer asked).
          const job = await getJob(rereadJob.current, abort.signal)
          if (abort.signal.aborted) return
          // A completed job stored its reading in the same step that completed it: the reading fetched
          // just before was the old one, so read it again rather than call the re-read failed.
          waiting = job.state === 'queued' || job.state === 'running' || job.state === 'completed'
          if (job.state === 'completed') {
            completedMisses.current += 1
            if (completedMisses.current > MAX_COMPLETED_MISSES) {
              // The reading never showed (replaced by a later re-read, say): stop waiting and show the latest
              // one for confirmation. Nothing is sent: `confirmed` is null after a re-read.
              rereadJob.current = null
              waiting = false
            }
          }
          if (!waiting && rereadJob.current !== null) {
            rereadJob.current = null // ended with no new reading: the earlier one stands
            setRereadFailed(true)
          }
        }
        if (waiting && found.designJobId === null) {
          setPhase('reading')
          timer = setTimeout(() => {
            reloadRef.current()
            void step()
          }, POLL_MS)
          return
        }
        setItems(found.items)
        setExtras(found.extras)
        setInterpretJobId(found.interpretJobId)
        if (found.designJobId !== null) {
          // Started already (another tab, or before a reload): the class shows its job.
          setPhase('idle')
          reloadRef.current()
        } else if (found.refusal !== null) {
          setRefusal(found.refusal)
          setPhase('refused')
        } else if (confirmed.current === null || confirmed.current !== found.interpretJobId) {
          // Nothing is designed or fetched until the instructor agrees to the reading (#1538), and
          // only to the reading they saw: a different one stored since needs its own confirmation.
          confirmed.current = null
          chose.current = false
          setPhase('confirm')
        } else if (!chose.current && heldNeed(found.items) !== null) {
          // Over the plan: nothing is sent (the design job takes the class credit) until the instructor chooses.
          setHeld(heldNeed(found.items))
          setPhase('choose')
        } else {
          setPhase('starting')
          setUnanswered(false)
          await untilLate((listener) => designFromInterpretation(classId, confirmed.current, false, listener), still)
          if (abort.signal.aborted) return
          setPhase('idle')
          reloadRef.current()
        }
      } catch (error) {
        if (abort.signal.aborted) return
        if (error instanceof ApiError && error.reason === 'not_ready') {
          slow.answered()
          if (stillReading.current) {
            setPhase('reading')
            timer = setTimeout(() => {
              reloadRef.current()
              void step()
            }, POLL_MS)
          } else {
            // No reading was stored and no job is running: it failed. A class not made on the start screen says nothing.
            setPhase(recallRequest(classId) === null ? 'idle' : 'failed')
          }
        } else if (error instanceof ApiError && error.status === 409) {
          // The refusal's own code, so a fresh `not_connected` offers Interpret again at once, as a stored one does.
          setRefusal(error.reason)
          setPhase('refused')
        } else if (error instanceof OutcomeUnknownError && !lost) {
          // The design may have started: the reading's answer says so. Asked for again, it is the same job
          // (`classes/interpretation.py`), so once more is harmless; then the instructor decides.
          lost = true
          timer = setTimeout(() => void step(), POLL_MS)
        } else if (slow.tolerate(error)) {
          timer = setTimeout(() => void step(), POLL_MS) // a slow answer is not a failure: ask again
        } else {
          setUnanswered(error instanceof OutcomeUnknownError)
          setPhase('error')
        }
      }
    }
    void step()
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [active, classId, round, leaving])

  const retry = useCallback(() => {
    setPhase('reading')
    setRound((n) => n + 1)
  }, [])
  const designWithinPlan = useCallback(() => {
    chose.current = true
    setPhase('starting')
    setRound((n) => n + 1)
  }, [])
  const confirm = useCallback((shown: string) => {
    confirmed.current = shown
    rereads.current += 1
    setRereadFailed(false)
    setPhase('starting')
    setRound((n) => n + 1)
  }, [])
  const reread = useCallback(
    (body: RereadBody, refused: (error: unknown) => void): Promise<unknown> => {
      const mine = ++rereads.current
      const left = leaving()
      return new Promise((resolve) => {
        let taken = false
        let unanswered = false
        const take = (job: string) => {
          if (taken || mine !== rereads.current) return
          taken = true
          rereadJob.current = job
          completedMisses.current = 0
          setRereadFailed(false)
          confirmed.current = null
          setItems(null)
          setExtras(NO_EXTRAS)
          setPhase('reading')
          reloadRef.current()
          setRound((n) => n + 1)
          resolve(null)
        }
        // No answer: when the class is being read again, or was, that is it. Else the answers stay, and
        // the same ones sent again are read once (`classes/reread.py`).
        const look = async () => {
          const found = await rereadOf(classId, body.interpretJobId).catch(() => null)
          if (found !== null) take(found)
          if (!taken) unanswered = true
          resolve(new OutcomeUnknownError())
        }
        const listener: Listener = (late) => {
          if (late) void look()
        }
        listener.still = () => {
          if (left() || mine !== rereads.current) throw new SupersededError()
        }
        rereadClass(classId, body, listener).then(take, (error: unknown) => {
          if (error instanceof OutcomeUnknownError) void look()
          else if (!unanswered) resolve(error)
          else if (!taken && mine === rereads.current) refused(error)
        })
      })
    },
    [classId, leaving],
  )
  const confirmation =
    active && phase === 'confirm' && interpretJobId !== null
      ? { interpretJobId, onDesign: () => { confirm(interpretJobId) }, onReread: reread, rereadFailed }
      : null
  return { phase: active ? phase : 'idle', items, extras, interpretJobId, refusal, unanswered, held, designWithinPlan, confirmation, retry }
}
