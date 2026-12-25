import { useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { getJob, isWorking, stopJob, type Job } from '../api/jobs'
import { errorMessage } from '../api/messages'
import { useT } from '../i18n/I18n'
import type { Progress } from './useJobProgress'

export interface StopJob {
  /** Nothing can be stopped now: the job does not work, a stop is on its way, or it is not known what became of one. */
  off: boolean
  /** Why the last press stopped nothing, in plain words. */
  error: string | null
  /** No answer came, and the job could not be read either: nothing is sent before `check` has read it. */
  unsure: boolean
  press: () => void
  check: () => void
}

/**
 * The Stop of a job that works (#1665). It ends work and never costs a result: it is off once the job is
 * known not to work, and the server refuses one that comes too late (`stopJob`). That refusal is no error:
 * the job is read again, `onOver` is called, and the page shows what the job made. After a lost answer the
 * job is read before anything more can be sent.
 */
export function useStopJob({
  job,
  progress,
  onJob,
  onOver,
}: {
  /** The job as read, or null before the first answer. */
  job: Job | null
  progress: Pick<Progress, 'cancelRequested' | 'over'>
  onJob: (job: Job) => void
  /** The job did not work any more when the stop arrived. */
  onOver?: () => void
}): StopJob {
  const t = useT()
  const [state, setState] = useState<'idle' | 'busy' | 'unsure' | 'over'>('idle')
  const [error, setError] = useState<string | null>(null)
  // Two presses can come before the page is drawn again.
  const sent = useRef(false)
  // A stop that is known to have taken, or a job that is over, answers what the last press left open.
  const settled = progress.cancelRequested || progress.over || (job !== null && (job.cancelRequested || !isWorking(job)))
  const off = state !== 'idle' || job === null || settled

  const over = async (id: string) => {
    setState('over')
    onOver?.()
    try {
      onJob(await getJob(id))
      setState('idle') // the job's own state says it from here
    } catch {
      // Stop stays off: the page's own reading of the job goes on.
    }
  }

  const read = async (id: string) => {
    setState('busy')
    setError(null)
    let now: Job
    try {
      now = await getJob(id)
    } catch {
      setState('unsure')
      return
    }
    onJob(now)
    setState('idle')
    if (!isWorking(now)) onOver?.()
    else if (!now.cancelRequested) setError(t('job.stop.notTaken'))
  }

  const run = (task: (id: string) => Promise<void>) => {
    if (job === null || sent.current) return
    sent.current = true
    void task(job.id).finally(() => {
      sent.current = false
    })
  }

  const send = async (id: string) => {
    setState('busy')
    setError(null)
    try {
      onJob(await stopJob(id))
      setState('idle')
    } catch (failure) {
      if (!(failure instanceof ApiError) || failure.status >= 500) return read(id)
      if (failure.status === 409) return over(id)
      setError(errorMessage(failure))
      setState('idle')
    }
  }

  return {
    off,
    error: settled ? null : error,
    unsure: state === 'unsure' && !settled,
    press: () => {
      if (!off) run(send)
    },
    check: () => {
      run(read)
    },
  }
}
