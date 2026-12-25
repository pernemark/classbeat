import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import type { ClassSummary } from '../../api/classes'
import { NoAnswerError } from '../../api/deadline'
import { failureText } from '../../api/jobMessages'
import { getJob, isTerminal } from '../../api/jobs'
import {
  checkHandoff,
  designOnMix,
  getHandoff,
  needsReconnect,
  notNow,
  overrideHandoff,
  startHandoff,
  swedebeatError,
  type Handoff,
} from '../../api/swedebeatMatch'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useRead } from '../../hooks/useRead'
import { useStart } from '../../hooks/useStart'
import { useT } from '../../i18n/I18n'
import { slowPollGate } from '../../lib/readState'
import { dropActionKey } from '../../lib/submittedInput'
import { useRouter } from '../../router/Router'
import { useAction } from '../forms'

export const timing = { pollMs: 2000 }

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * The manual step in the Swedebeat app (ADR 0016 section 7), as the server keeps it (`classes/handoff.py`),
 * and what the user can do with it. The check and the design are jobs; starting the step again returns the
 * live one, and saying which mix is right twice changes nothing more.
 */
export function useNextStep(summary: ClassSummary, onReload: () => void) {
  const t = useT()
  const { navigate } = useRouter()
  const classId = summary.id
  const checkScope = `swedebeat-check.${classId}`
  const designScope = `swedebeat-design.${classId}`
  const [expired, setExpired] = useState(false)
  /** The step is over: a check or a design of it that got no answer is not the next step's. */
  const expire = useCallback(() => {
    dropActionKey(checkScope)
    dropActionKey(designScope)
    setExpired(true)
  }, [checkScope, designScope])
  const readLive = async (signal?: AbortSignal): Promise<Handoff | null> => {
    try {
      return await getHandoff(classId, signal)
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 410)) throw error
      expire()
      return null
    }
  }
  const read = useRead(readLive, classId)
  const handoff = read.data ?? null
  const setHandoff = read.replace
  const [dismissed, setDismissed] = useState(false)
  const [reconnect, setReconnect] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [jobProblem, setJobProblem] = useState<string | null>(null)
  const check = useStart()
  const design = useStart()
  const right = useCheckedWrite<Handoff | null>({ read: () => readLive(), show: setHandoff, holdBack: 'left' })
  const later = useAction()
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // The verify job is short; read the step again once it ends.
  const waitFor = async (jobId: string) => {
    setWaiting(true)
    setJobProblem(null)
    try {
      const slow = slowPollGate()
      slow.answered() // the step is on screen: there is something to keep showing from the first poll
      for (;;) {
        await pause(timing.pollMs)
        if (!alive.current) return
        let job
        try {
          job = await getJob(jobId)
        } catch (error) {
          if (slow.tolerate(error)) continue // one slow answer is not a failure: ask again
          throw error
        }
        slow.answered()
        if (!isTerminal(job.state)) continue
        if (job.state === 'failed') {
          if (job.errorCategory === 'needs_reconnect') setReconnect(true)
          setJobProblem(failureText(job.errorCategory, job.kind).title)
        } else if (job.state !== 'completed') {
          setJobProblem(t('swnext.stopped'))
        }
        break
      }
      const fresh = await getHandoff(classId)
      if (alive.current && fresh !== null) setHandoff(fresh)
    } catch (error) {
      // The check was accepted: a read of it that brings nothing is not the check failing.
      if (!(error instanceof NoAnswerError)) throw error
      if (alive.current) setJobProblem(t('read.stale'))
    } finally {
      if (alive.current) setWaiting(false)
    }
  }

  const describe = (error: unknown) => {
    if (needsReconnect(error)) setReconnect(true)
    if (error instanceof ApiError && error.status === 410) {
      expire()
      setHandoff(null)
    }
    return swedebeatError(error)
  }

  // An earlier check did run after all: the step holds what it found.
  const { reload } = read
  useEffect(() => {
    if (check.other) void reload()
  }, [check.other, reload])

  const checked = handoff !== null && handoff.checkedAt !== null
  /** "I made the mix" and "Check again". */
  const press = () => {
    setReconnect(false)
    setExpired(false)
    void check.start({
      scope: checkScope,
      button: t(checked ? 'swnext.checkAgain' : 'swnext.made'),
      unknown: 'unknown.start.check',
      task: async (key, listener, _none, turn) => {
        if (handoff === null) {
          const opened = await startHandoff(classId, listener)
          turn()
          setHandoff(opened)
        }
        return checkHandoff(classId, picked, key, listener)
      },
      done: async (answer) => {
        if (answer.handoff !== null) setHandoff(answer.handoff)
        if (answer.jobId !== null) await waitFor(answer.jobId)
      },
      describe,
    })
  }

  const chosen = picked ?? handoff?.mixId ?? (handoff?.candidates.length === 1 ? handoff.candidates[0]! : null)
  /** "That's the one". */
  const confirm = () => {
    if (chosen === null) return
    void right.send((listener) => overrideHandoff(classId, chosen, listener), {
      about: chosen,
      went: (seen) => seen?.state === 'verified' && seen.mixId === chosen,
      done: (answer) => {
        if (answer !== null) setHandoff(answer)
      },
      describe,
    })
  }

  const startDesign = () => {
    void design.start({
      scope: designScope,
      button: t('swnext.design'),
      task: (key, listener) => designOnMix(classId, key, listener),
      done: (answer) => {
        if (answer.jobId !== null) navigate(`/jobs/${answer.jobId}`)
        else onReload()
      },
      describe,
    })
  }

  const putOff = () => {
    void later.run(async () => {
      await notNow(classId)
      setDismissed(true)
    }, describe)
  }

  return {
    handoff,
    loaded: read.data !== undefined || read.failure !== null,
    read,
    expired,
    dismissed,
    showAgain: () => {
      setDismissed(false)
    },
    reconnect,
    picked,
    setPicked,
    waiting,
    jobProblem,
    checked,
    chosen,
    check,
    design,
    right,
    laterError: later.error,
    // One at a time; a late one may still change the step.
    busy: check.busy || design.busy || right.busy || later.busy || waiting,
    press,
    confirm,
    startDesign,
    putOff,
  }
}
