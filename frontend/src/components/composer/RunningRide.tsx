import type { ReactNode } from 'react'
import { retryLabel, designSteps, stageLabel, waitingToStart } from '../../api/jobMessages'
import { stopJob, type Job } from '../../api/jobs'
import { ApiError } from '../../api/client'
import { errorMessage } from '../../api/messages'
import type { DraftSegment } from '../../api/draftTypes'
import type { Progress } from '../../hooks/useJobProgress'
import { useNow } from '../../hooks/useNow'
import { useSmallPhone } from '../../hooks/useSmallPhone'
import { useT } from '../../i18n/I18n'
import { t as translate } from '../../i18n/t'
import { lengthLabel } from '../../lib/classCards'
import { estimate, stepTimes } from '../../lib/jobEstimate'
import { readySongs } from '../../lib/songMarks_calc'
import type { RideJob } from '../../lib/songRide_policy'
import { totalSeconds } from '../../lib/workout'
import { boxHeight } from '../classes/plotHeight_calc'
import { ProfileChart } from '../classes/ProfileChart'
import { Notice, useAction } from '../forms'
import { GhostProfile } from '../jobs/GhostProfile'
import { SongSlots } from '../ride/SongSlots'
import { BeatBars } from '../ui/beat-bars'
import { Button } from '../ui/button'

function cancelError(error: unknown): string {
  // 409: the job ended on its own meanwhile; the class is read again by itself.
  if (error instanceof ApiError && error.status === 409) return translate('job.cancelError.finished')
  return errorMessage(error)
}

/**
 * A sketch or a song search as it runs on the class page (#1665): the ride first, where the finished
 * chart will stand, the song slots under it, one line of status, and what the instructor can do now.
 * Every word of it comes from the job's state and events.
 */
export function RunningRide({
  job,
  followed,
  progress,
  title,
  segments,
  fallback,
  notice,
  onJob,
}: {
  job: Exclude<RideJob, null>
  /** The job as read, or null before the first answer. */
  followed: Job | null
  progress: Progress
  title: string
  /** The class's parts; null before the first version, and then the ride is the rough one. */
  segments: readonly DraftSegment[] | null
  /** The status while the job has told of no step. */
  fallback: string
  /** What to say under the status (the job cannot be read). */
  notice: ReactNode
  onJob: (job: Job) => void
}) {
  const t = useT()
  const action = useAction()
  const small = useSmallPhone()
  const stopping = followed?.cancelRequested === true || progress.cancelRequested
  const current = progress.stage ?? followed?.stage ?? null
  const waiting = followed?.state === 'queued' && progress.stage === null
  const now = useNow(1000, followed !== null)
  const seconds = [...stepTimes(progress.stageStarts, now)].reverse().find((s) => s.stage === current)?.seconds ?? null
  const slow = followed !== null && current !== null && estimate(designSteps(followed.kind, false), current, seconds).slow
  const songs = job === 'songs' ? readySongs(progress.songs) : null
  const step = stopping
    ? t('job.stopping')
    : progress.retry !== null
      ? retryLabel(progress.retry)
      : waiting
        ? waitingToStart()
        : current !== null
          ? stageLabel(current)
          : fallback
  const length = segments === null ? 0 : totalSeconds(segments as DraftSegment[])
  const stop = () => {
    if (followed === null) return
    void action.run(async () => {
      onJob(await stopJob(followed.id))
    }, cancelError)
  }
  return (
    <div className={`flex flex-col ${small ? 'gap-2' : 'gap-3'}`} data-testid="running-ride">
      {segments !== null && segments.length > 0 ? (
        <ProfileChart
          segments={segments as DraftSegment[]}
          title={title}
          songs={null}
          tall
          under={songs === null ? undefined : <SongSlots songs={songs} />}
        />
      ) : (
        <div style={{ height: boxHeight(small) }}>
          <GhostProfile className="h-full" />
        </div>
      )}
      <div role="status" aria-live="polite" data-testid="job-status" className="flex flex-col gap-1">
        <p className="m-0 flex flex-wrap items-center gap-x-2">
          <BeatBars />
          {songs?.counted === true && songs.of !== null ? (
            <strong className="text-text tabular-nums" data-testid="songs-ready">
              {t('job.songs.ready', { ready: songs.positions.length, count: songs.of })}
            </strong>
          ) : null}
          {/* Seen only where the state line has no room for it; read out from there. */}
          {length > 0 ? (
            <span aria-hidden="true" className="hidden [@media(max-width:22.4rem)_and_(max-height:40rem)]:inline" data-testid="ride-length">
              {lengthLabel(length)}
            </span>
          ) : null}
          <span className="text-sm">{step}</span>
        </p>
        {songs?.restarted === true ? <p className="m-0">{t('job.songs.restarted')}</p> : null}
        {slow && !stopping ? <p className="m-0">{t('job.slowStep')}</p> : null}
      </div>
      {notice}
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      <p className="m-0 text-sm">{t(job === 'songs' ? 'cw.running.leaveSongs' : 'cw.running.leave')}</p>
      <p className="m-0">
        <Button variant="secondary" disabled={followed === null || action.busy || stopping} onClick={stop}>
          {t(job === 'songs' ? 'job.stopSongs' : 'job.stop')}
        </Button>
      </p>
    </div>
  )
}
