import { retryLabel, designSteps, stageLabel, waitingToStart, youCanLeave } from '../../api/jobMessages'
import { stopJob, type Job } from '../../api/jobs'
import { ApiError } from '../../api/client'
import { errorMessage } from '../../api/messages'
import type { DraftSegment } from '../../api/draftTypes'
import type { Progress } from '../../hooks/useJobProgress'
import { useNow } from '../../hooks/useNow'
import { useT } from '../../i18n/I18n'
import { t as translate } from '../../i18n/t'
import { estimate, stepTimes } from '../../lib/jobEstimate'
import { readySongs } from '../../lib/songMarks_calc'
import type { RideJob } from '../../lib/songRide_policy'
import { Notice, useAction } from '../forms'
import { SongLine } from '../ride/SongLine'
import { WorkRide } from '../ride/WorkRide'
import { Button } from '../ui/button'

function cancelError(error: unknown): string {
  // 409: the job ended on its own meanwhile; the class is read again by itself.
  if (error instanceof ApiError && error.status === 409) return translate('job.cancelError.finished')
  return errorMessage(error)
}

/**
 * A sketch or a song search as it runs on the class page (#1665): the step it is in, the songs that
 * are ready, the ride, and what the instructor can do now (leave or stop). Every word of it comes
 * from the job's state and events.
 */
export function RunningRide({
  job,
  followed,
  progress,
  segments,
  onJob,
}: {
  job: Exclude<RideJob, null>
  /** The job as read, or null before the first answer. */
  followed: Job | null
  progress: Progress
  segments: readonly DraftSegment[] | null
  onJob: (job: Job) => void
}) {
  const t = useT()
  const action = useAction()
  const stopping = followed?.cancelRequested === true || progress.cancelRequested
  const current = progress.stage ?? followed?.stage ?? null
  const waiting = followed?.state === 'queued' && progress.stage === null
  const now = useNow(1000, followed !== null)
  const seconds = [...stepTimes(progress.stageStarts, now)].reverse().find((s) => s.stage === current)?.seconds ?? null
  const slow = followed !== null && current !== null && estimate(designSteps(followed.kind, false), current, seconds).slow
  const stop = () => {
    if (followed === null) return
    void action.run(async () => {
      onJob(await stopJob(followed.id))
    }, cancelError)
  }
  return (
    <div className="flex flex-col gap-3" data-testid="running-ride">
      <div role="status" aria-live="polite" className="flex flex-col gap-1">
        {job === 'songs' ? <SongLine songs={readySongs(progress.songs)} /> : null}
        {stopping ? (
          <p className="m-0">{t('job.stopping')}</p>
        ) : progress.retry !== null ? (
          <p className="m-0">{retryLabel(progress.retry)}</p>
        ) : waiting ? (
          <p className="m-0">{waitingToStart()}</p>
        ) : current !== null ? (
          <p className="m-0">{stageLabel(current)}</p>
        ) : null}
        {slow && !stopping ? <p className="m-0">{t('job.slowStep')}</p> : null}
      </div>
      <WorkRide segments={segments} songs={job === 'songs' ? readySongs(progress.songs) : null} />
      <p className="m-0 text-sm">{youCanLeave()}</p>
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      <p className="m-0">
        <Button variant="secondary" disabled={followed === null || action.busy || stopping} onClick={stop}>
          {t('job.stop')}
        </Button>
      </p>
    </div>
  )
}
