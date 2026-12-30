import { useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { getJob, isWorking, stopJob, type Job } from '../api/jobs'
import { useCheckedWrite, type CheckedWrite } from './useCheckedWrite'
import type { Progress } from './useJobProgress'

export interface StopJob {
  /** Nothing can be stopped now: the job does not work, a stop is on its way, or it is not known what became of one. */
  off: boolean
  /** Why the server refused the last press, in plain words. */
  error: string | null
  /** For `WriteUnknown`: the answer is late or lost, and what the job said when it was read. */
  write: CheckedWrite
  press: () => void
}

/**
 * The Stop of a job that works (#1665), as a `useCheckedWrite`. It ends work and never costs a result: it is off
 * once the job is known not to work, and the server refuses one that comes too late (`stopJob`). That refusal is no
 * error: the job is read again, `onOver` is called, and the page shows what the job made. After a lost answer the job
 * is read, and only when that says that the work goes on can another be sent.
 *
 * Not `whileShown`: who presses Stop and leaves did ask for it, and the server decides whether there is work to stop.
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
  const id = job?.id ?? ''
  const write = useCheckedWrite<Job>({ read: () => getJob(id), show: onJob, sure: true })
  /** The server said that this job does not work: true until the job itself says it, too. */
  const [late, setLate] = useState(false)
  // A stop that is known to have taken, or a job that is over, answers what the last press left open.
  const settled = late || progress.cancelRequested || progress.over || (job !== null && (job.cancelRequested || !isWorking(job)))
  const { unknown, drop } = write
  useEffect(() => {
    if (settled && unknown) drop()
  }, [settled, unknown, drop])

  const press = () => {
    if (job === null || settled) return
    void write.send((listener) => stopJob(id, listener), {
      went: (seen) => seen.cancelRequested || !isWorking(seen),
      already: (error) => error instanceof ApiError && error.status === 409,
      done: async (answer, seen) => {
        const now = answer ?? seen
        if (now !== null) {
          onJob(now)
          if (!isWorking(now)) onOver?.()
          return
        }
        setLate(true)
        onOver?.()
        try {
          onJob(await getJob(id))
          setLate(false) // the job's own state says it from here
        } catch {
          // Stop stays off: the page's own reading of the job goes on.
        }
      },
    })
  }

  return { off: job === null || settled || write.busy, error: settled ? null : write.error, write: { ...write, wentLate: false }, press }
}
