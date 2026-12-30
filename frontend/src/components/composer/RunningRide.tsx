import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { retryLabel, designSteps, stageLabel, waitingToStart } from '../../api/jobMessages'
import type { Job } from '../../api/jobs'
import type { Progress } from '../../hooks/useJobProgress'
import { useNow } from '../../hooks/useNow'
import { useSmallPhone } from '../../hooks/useSmallPhone'
import { useStopJob } from '../../hooks/useStopJob'
import { useT } from '../../i18n/I18n'
import { estimate, stepTimes } from '../../lib/jobEstimate'
import { readySongs } from '../../lib/songMarks_calc'
import type { RideJob } from '../../lib/songRide_policy'
import { boxHeight } from '../classes/plotHeight_calc'
import { GhostProfile } from '../jobs/GhostProfile'
import { StopButton } from '../jobs/StopButton'
import { SongSlots } from '../ride/SongSlots'
import { BeatBars } from '../ui/beat-bars'

/** The room for a song search at the class's own ride: under its drawing, and under it all. Null until it is drawn. */
export interface RidePlace {
  slots: HTMLElement | null
  status: HTMLElement | null
  /** The light's line for a song, free while songs are found. */
  light: HTMLElement | null
}

/**
 * A sketch or a song search as it runs on the class page (#1665): the ride first, the song slots under it, one
 * line of status, and what the instructor can do now. A search is drawn at the class's own ride, whose place, light and
 * controls go on (`place`); before the first version the ride is the rough one. Every word of it comes from the job's
 * state and events. The status is not atomic: with each song only the count is read out, not the step again.
 */
export function RunningRide({
  job,
  followed,
  progress,
  place,
  fallback,
  notice,
  onJob,
  onOver,
}: {
  job: Exclude<RideJob, null>
  /** The job as read, or null before the first answer. */
  followed: Job | null
  progress: Progress
  place: RidePlace | null
  /** The status while the job has told of no step. */
  fallback: string
  /** What to say under the status (the job cannot be read). */
  notice: ReactNode
  onJob: (job: Job) => void
  /** A stop came too late: the job is over or waits, so the class has something new. */
  onOver: () => void
}) {
  const t = useT()
  const stop = useStopJob({ job: followed, progress, onJob, onOver })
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
  const count = songs?.counted === true && songs.of !== null ? t('job.songs.ready', { ready: songs.positions.length, count: songs.of }) : null
  // On a short screen the status is below the fold: the count is seen in the light, and only read out from the status.
  const inLight = small && place !== null
  const status = (
    <div className="flex flex-col gap-3" data-testid="running-ride">
      <div role="status" aria-live="polite" aria-atomic="false" data-testid="job-status" className="flex flex-col gap-1">
        <p className="m-0 flex flex-wrap items-center gap-x-2">
          <BeatBars />
          {count !== null ? (
            <strong className={inLight ? 'sr-only' : 'text-text tabular-nums'} data-testid="songs-ready">
              {count}
            </strong>
          ) : null}
          <span className="text-sm">{step}</span>
        </p>
        {songs?.restarted === true ? <p className="m-0">{t('job.songs.restarted')}</p> : null}
        {slow && !stopping ? <p className="m-0">{t('job.slowStep')}</p> : null}
      </div>
      {notice}
      <p className="m-0 text-sm">
        {t(job === 'songs' ? 'cw.running.leaveSongs' : 'cw.running.leave')}
        {/* ADR 0039: a first sketch that is stopped takes its empty class with it. */}
        {job === 'sketch' ? ` ${t('cw.running.stopSketch')}` : null}
      </p>
      <StopButton stop={stop}>{t(job === 'songs' ? 'job.stopSongs' : 'job.stop')}</StopButton>
    </div>
  )
  if (place !== null) {
    return (
      <>
        {place.slots !== null && songs !== null ? createPortal(<SongSlots songs={songs} />, place.slots) : null}
        {place.status !== null ? createPortal(status, place.status) : null}
        {place.light !== null && inLight && count !== null ? createPortal(<span className="tabular-nums">{count}</span>, place.light) : null}
      </>
    )
  }
  return (
    <div className="flex flex-col gap-1 text-[0.9375rem] text-muted sm:gap-2">
      <LightRoom />
      <div className="sm:py-3">
        <div style={{ height: boxHeight(small) }}>
          <GhostProfile className="h-full" />
        </div>
      </div>
      {status}
    </div>
  )
}

/** About as high as the light that stands over the ride (`RideLight`), so that the first ride comes where the rough one was. */
function LightRoom() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-1 rounded-lg bg-raised px-4 py-2 sm:py-3">
      <span className="font-display text-4xl leading-none">{'\u00a0'}</span>
      <span className="text-base leading-snug">{'\u00a0'}</span>
      <span className="font-display text-xl leading-tight sm:text-2xl">{'\u00a0'}</span>
      <span className="text-[0.8125rem] leading-tight">{'\u00a0'}</span>
    </div>
  )
}
