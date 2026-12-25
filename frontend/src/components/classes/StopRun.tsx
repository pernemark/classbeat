import { getJob, isTerminal, stopJob, type Job } from '../../api/jobs'
import { ApiError } from '../../api/client'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'
import { WriteUnknown } from '../WriteUnknown'
import { Button } from '../ui/button'

/**
 * Stop, under the progress of a running save or send. Stopping twice does no more than once
 * (`jobs/user.py cancel`), and the job says whether it went through. A job that ended meanwhile says how
 * by itself, so its 409 needs no words.
 */
export function StopRun({
  jobId,
  stopping,
  over,
  setJob,
}: {
  jobId: string
  stopping: boolean
  over: boolean
  setJob: (job: Job) => void
}) {
  const t = useT()
  // Sent also for who left the page at once: they want it stopped.
  const stop = useCheckedWrite<Job>({ read: () => getJob(jobId), show: setJob })
  return (
    <>
      <WriteUnknown write={stop}>{stopping || over ? <></> : null}</WriteUnknown>
      {stop.error ? <Notice kind="error">{stop.error}</Notice> : null}
      <Button
        variant="secondary"
        disabled={stop.busy || stopping || over}
        onClick={() => {
          void stop.send((listener) => stopJob(jobId, listener), {
            went: (seen) => seen.cancelRequested || isTerminal(seen.state),
            already: (error) => error instanceof ApiError && error.reason === 'not_cancellable',
            done: (answer) => {
              if (answer !== null) setJob(answer)
            },
          })
        }}
      >
        {t('class.save.stop')}
      </Button>
    </>
  )
}
