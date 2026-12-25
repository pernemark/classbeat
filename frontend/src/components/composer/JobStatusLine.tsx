import { useCallback, useEffect, useRef } from 'react'
import type { ClassSummary } from '../../api/classes'
import type { DraftSegment } from '../../api/draftTypes'
import { isTerminal } from '../../api/jobs'
import { useJobProgress } from '../../hooks/useJobProgress'
import { useT } from '../../i18n/I18n'
import type { CatalogueKey } from '../../i18n/en'
import { SKETCH } from '../../lib/composer/workspaceKind'
import { rideJob } from '../../lib/songRide_policy'
import { ReadFailed } from '../ReadFailed'
import { BeatBars } from '../ui/beat-bars'
import { RunningRide } from './RunningRide'

type OpenJob = NonNullable<ClassSummary['openJob']>

/** The plain words for the job that runs (ADR 0038 section 10.2: "one status line while a job runs"). */
export function statusKey(job: OpenJob, phaseTwo: boolean, currentOrigin: string | null): CatalogueKey {
  switch (job.kind) {
    case 'interpret_request':
      return 'cw.status.reading'
    case 'design_draft':
      return 'cw.status.sketching'
    case 'revise_draft':
      return currentOrigin === SKETCH || currentOrigin === null ? 'cw.status.sketching' : 'cw.status.revising'
    case 'design_with_songs':
    case 'revise_songs':
      return phaseTwo ? 'cw.status.phase2' : 'cw.status.songs'
    case 'save_workout':
      return 'cw.status.saving'
    case 'update_workout':
      return 'cw.status.updating'
    default:
      return 'cw.status.other'
  }
}

/**
 * One status line for the job that runs; for a first sketch and a song search the ride as the
 * picture of the work instead, with its own line (`RunningRide`, #1665). It follows the job's events and reads the
 * class again when the job ends, which is what lets the driver take its next step.
 */
export function JobStatusLine({
  job,
  phaseTwo,
  currentOrigin,
  segments = null,
  title = '',
  onFinished,
}: {
  job: OpenJob
  /** The job makes the playlist and the class of an approved list (`inPhaseTwo`). */
  phaseTwo: boolean
  currentOrigin: string | null
  /** The class's parts, for the ride a song search is drawn on; null before the first version. */
  segments?: readonly DraftSegment[] | null
  /** The class's title, which names that ride's chart. */
  title?: string
  onFinished: () => void
}) {
  const t = useT()
  const { job: followed, progress, problem, setJob, follow } = useJobProgress(job.id)
  // A job that waits for the approval is over for this line too: the class is read again, which shows
  // the waiting list (the progress hook stops following at that state, so nothing else would). So is one that is gone or
  // no longer ours to read (404, 401): the hook has stopped, and the class's own answer says what is true.
  const lost = problem === 'not_found' || problem === 'signed_out'
  const over = lost || (followed !== null && (isTerminal(followed.state) || followed.state === 'waiting_for_approval'))
  const told = useRef(false)
  const tell = useCallback(() => {
    if (told.current) return
    told.current = true
    onFinished()
  }, [onFinished])
  useEffect(() => {
    if (over) tell()
  }, [over, tell])
  const ride = rideJob(job.kind, phaseTwo, currentOrigin)
  const line = t(statusKey(job, phaseTwo, currentOrigin))
  // The job cannot be read: what is drawn stays, and reading again is safe (it starts nothing).
  const notice = problem === 'failed' ? <ReadFailed failure="failed" onRetry={follow} message={t('job.dropped')} /> : null
  return (
    <div className="flex flex-col gap-3 text-[0.9375rem] text-muted">
      {ride !== null ? (
        <RunningRide
          job={ride}
          followed={followed}
          progress={progress}
          title={title}
          segments={segments}
          fallback={line}
          notice={notice}
          onJob={setJob}
          onOver={tell}
        />
      ) : (
        <>
          <div role="status" aria-live="polite" data-testid="job-status">
            <p className="m-0 flex items-center gap-2">
              <BeatBars />
              {line}
            </p>
          </div>
          {notice}
        </>
      )}
    </div>
  )
}
