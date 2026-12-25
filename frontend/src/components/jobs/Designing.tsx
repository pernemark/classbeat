import { useContext } from 'react'
import { designSteps, mixStageLabel, retryLabel, stageLabel, waitingForSlot, waitingToStart, youCanLeave } from '../../api/jobMessages'
import { cancelJob, type Job } from '../../api/jobs'
import { ApiError } from '../../api/client'
import { isSongKind } from '../../api/songs'
import type { Progress } from '../../hooks/useJobProgress'
import { useNow } from '../../hooks/useNow'
import { clock, estimate, stepTimes } from '../../lib/jobEstimate'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { t as translate } from '../../i18n/t'
import { readySongs } from '../../lib/songMarks_calc'
import { recallInput, recallPick } from '../../lib/submittedInput'
import { Notice, useAction } from '../forms'
import { Button } from '../ui/button'
import { Card as Panel } from '../ui/card'
import { PageHeading } from '../ui/page-heading'
import { DesigningSteps, stepNumber } from './DesigningSteps'
import { RideShown } from '../ride/rideShown'
import { SongLine } from '../ride/SongLine'
import { SongSlots } from '../ride/SongSlots'
import { GhostProfile } from './GhostProfile'

// What the current step is doing, by the tools it called (owner, 2026-11-28): plain words with a count.
const ACTIVITY: readonly { tool: string; key: CatalogueKey }[] = [
  { tool: 'search_tracks', key: 'job.activity.search_tracks' },
  { tool: 'check_pool', key: 'job.activity.check_pool' },
  { tool: 'get_pool', key: 'job.activity.get_pool' },
  { tool: 'check_song_list', key: 'job.activity.check_song_list' },
  { tool: 'get_music', key: 'job.activity.get_music' },
  { tool: 'preview_draft', key: 'job.activity.preview_draft' },
]

function cancelError(error: unknown): string {
  // 409: the design ended on its own meanwhile; the page switches to the result by itself.
  if (error instanceof ApiError && error.status === 409) return translate('job.cancelError.finished')
  return translate('common.didNotWork')
}

/**
 * The designing state: the checklist, the live stage and Stop. On its own page it is the page's
 * main region (`h1`); `embedded` puts it inside the class workspace, under the page's own `h1`.
 */
export function Designing({
  job,
  progress,
  onJob,
  embedded = false,
}: {
  job: Job
  progress: Progress
  onJob: (job: Job) => void
  embedded?: boolean
}) {
  const t = useT()
  const action = useAction()
  const rideShown = useContext(RideShown)
  const stopping = job.cancelRequested || progress.cancelRequested
  const stop = () => {
    void action.run(async () => {
      onJob(await cancelJob(job.id))
    }, cancelError)
  }
  const waiting = job.state === 'queued' && progress.stage === null
  const picking = isSongKind(job.kind) && job.approvedAt === null
  const songs = picking ? readySongs(progress.songs) : null
  // The class name comes from the form this browser remembered; without it the title says "your class".
  const name = recallInput(job.id)?.title ?? recallPick(job.id)?.title ?? t('job.yourClass')
  const source = recallInput(job.id)?.music.source
  const steps = designSteps(job.kind, job.approvedAt !== null, source === 'none')
  const current = progress.stage ?? job.stage
  // Only this browser remembers the form; elsewhere the stage keeps its general words.
  const mixStage = source === 'mowl_swedebeat_mix' && current === 'music' && job.kind === 'design_draft'
  const step = stepNumber(steps, current)
  const active = job.state === 'queued' || job.state === 'running'
  const now = useNow(1000, active)
  const timed = stepTimes(progress.stageStarts, now)
  const times: Record<string, string> = {}
  for (const s of timed) if (s.seconds !== null) times[s.stage] = clock(s.seconds)
  const currentSeconds = [...timed].reverse().find((s) => s.stage === current)?.seconds ?? null
  const left = estimate(steps, current, currentSeconds)
  // `startedAt` is the server's time and `now` the browser's: a clock that differs by seconds shifts
  // the figure by as much, so `clock` shows a negative difference as 0:00 and the time is shown to the
  // second, not as a promise.
  const elapsed = progress.startedAt === null ? null : (now - progress.startedAt) / 1000
  const activity = ACTIVITY.filter((a) => (progress.stageTools[a.tool] ?? 0) > 0).map((a) =>
    t(a.key, { count: progress.stageTools[a.tool] ?? 0 }),
  )
  return (
    <Panel
      className={`flex w-full flex-col gap-5 rounded-3xl p-6 ${embedded ? '' : 'mx-auto max-w-2xl'}`}
      role="region"
      aria-labelledby="designing-title"
    >
      {/* Under the class's own ride (the designing view) the slots come first and no second ride is drawn. */}
      {rideShown && songs !== null ? <SongSlots songs={songs} /> : null}
      <div className="flex flex-col gap-2">
        <PageHeading
          eyebrow={embedded ? undefined : t('job.eyebrow')}
          title={picking ? t('job.findingSongs', { name }) : t('job.designing', { name })}
          titleId="designing-title"
          as={embedded ? 'h2' : 'h1'}
          size={embedded ? 'section' : 'page'}
          titleClassName="break-words"
        />
        <p className="m-0 flex flex-wrap gap-x-3 text-muted tabular-nums" data-testid="job-timing">
          {step !== null ? <span>{t('job.stepOf', { step, total: steps.length })}</span> : null}
          {elapsed !== null ? <span>{t('job.elapsed', { time: clock(elapsed) })}</span> : null}
          {waiting || stopping ? null : left.secondsLeft === null ? (
            <span>{t('job.left.longer')}</span>
          ) : left.secondsLeft < 60 ? (
            <span>{t('job.left.underMinute')}</span>
          ) : (
            <span>{t('job.left.about', { count: Math.round(left.secondsLeft / 60) })}</span>
          )}
        </p>
      </div>
      {rideShown ? null : (
        <div>
          <GhostProfile />
          {songs !== null ? <SongSlots songs={songs} /> : null}
        </div>
      )}
      <DesigningSteps steps={steps} current={current} times={times} />
      <div role="status" aria-live="polite" data-testid="progress" className="flex flex-col gap-1">
        <SongLine songs={songs} />
        {stopping ? (
          <p className="m-0">{t('job.stopping')}</p>
        ) : progress.retry !== null ? (
          <p className="m-0">{retryLabel(progress.retry)}</p>
        ) : progress.waitingForSlot && job.state === 'queued' ? (
          <p className="m-0">{waitingForSlot()}</p>
        ) : waiting ? (
          <p className="m-0">{waitingToStart()}</p>
        ) : mixStage ? (
          <p className="m-0">{mixStageLabel()}</p>
        ) : songs?.counted === true ? null : (
          // With the count shown, the step is named once: by the checklist.
          <p className="m-0">{stageLabel(current)}</p>
        )}
        {progress.operation === 'pending' ? <p className="m-0">{t('job.addingPlaylist')}</p> : null}
        {activity.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-muted" data-testid="job-activity">
            {activity.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : progress.toolCalls > 0 ? (
          <p className="m-0 text-muted">{t('job.toolCalls', { count: progress.toolCalls })}</p>
        ) : null}
        {left.slow && !stopping ? <p className="m-0 text-muted">{t('job.slowStep')}</p> : null}
      </div>
      <p className="m-0 text-muted">{youCanLeave()}</p>
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      <p className="m-0">
        <Button variant="secondary" disabled={action.busy || stopping} onClick={stop}>
          {t(picking ? 'job.stopSongs' : 'job.stop')}
        </Button>
      </p>
    </Panel>
  )
}
