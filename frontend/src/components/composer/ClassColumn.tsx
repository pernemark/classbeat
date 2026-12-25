import type { ReactNode } from 'react'
import type { ClassSummary } from '../../api/classes'
import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import type { WorkspaceChip } from '../../lib/composer/chip'
import { endedSongsKey } from '../../lib/composer/endedSongs'
import { useT } from '../../i18n/I18n'
import { lengthLabel } from '../../lib/classCards'
import { totalSeconds } from '../../lib/workout'
import { inPhaseTwo, rideJob } from '../../lib/songRide_policy'
import { Notice } from '../forms'
import { ProfileChart } from '../classes/ProfileChart'
import { ArrivingSongs } from '../ride/ArrivingSongs'
import { Button } from '../ui/button'
import { JobStatusLine } from './JobStatusLine'
import { SegmentList } from './SegmentList'
import { StateChip } from './StateChip'

export interface ClassColumnProps {
  summary: ClassSummary
  title: string
  chip: WorkspaceChip & { state: Parameters<typeof StateChip>[0]['state'] }
  segments: readonly DraftSegment[] | null
  songs: readonly Song[] | null
  hasList: boolean
  attached: number
  currentOrigin: string | null
  /** The More menu, on the state's line. */
  menu: ReactNode
  /** The class's next step, on the state's line; null on a phone, where the bottom bar has it. */
  step: ReactNode
  /** Under the title and its line: the save's confirmation, progress and outcome. */
  save: ReactNode
  /** Everything under the segments: notices and the More panel. */
  below: ReactNode
  /** A job of the class is queued or running. */
  runningJob: boolean
  canSwap: boolean
  swapping: boolean
  onSwap: (song: Song) => void
  onFinished: () => void
  onFindAgain: () => void
  onCreateAgain: () => void
  /** The error of the last Find songs again or Create the playlist again. */
  actionError: string | null
  actionBusy: boolean
}

/**
 * The class, right (ADR 0038 section 10.2): the title line with its state chip, one status line
 * while a job runs, the profile, the segments with their songs, and what belongs under them.
 */
export function ClassColumn(p: ClassColumnProps) {
  const t = useT()
  const job = p.summary.openJob
  const seconds = p.segments === null ? 0 : totalSeconds(p.segments as DraftSegment[])
  // The running job is drawn as the ride (#1665): one ride, and nothing about saving a class that has none.
  const phaseTwo = inPhaseTwo(p.summary)
  const ride = p.runningJob && job !== null ? rideJob(job.kind, phaseTwo, p.currentOrigin) : null
  const quiet = ride !== null || (p.runningJob && p.summary.currentRevisionId === null)
  // No list belongs to this sketch while its songs are found, or once that ended: an approved one is an older sketch's.
  const listless = ride !== null || p.chip.findAgain
  const ended = p.chip.findAgain ? endedSongsKey(p.summary.composer.fill) : null
  return (
    <div className="flex min-w-0 flex-col gap-4 [@media(max-width:40rem)_and_(max-device-height:42rem)]:gap-2">
      {/* The title has the column's width to itself; the state and the actions are the line under it. */}
      <h1 className="m-0 font-display text-3xl font-extrabold break-words">{p.title}</h1>
      <div className="flex items-start justify-between gap-3 lg:flex-wrap">
        {/* One row whatever the state says: a long label takes two lines inside it, so the ride under it never
            moves. From 1024 px the step only goes under it when 12rem are not left for the state. */}
        <div className="flex min-h-11 min-w-0 items-center gap-2 lg:flex-1 lg:basis-48" data-testid="class-state">
          {seconds > 0 ? <span className="shrink-0 whitespace-nowrap text-muted max-sm:order-last">{lengthLabel(seconds)}</span> : null}
          <StateChip state={p.chip.state} summary={p.summary} />
        </div>
        <div className="flex shrink-0 items-start gap-3 lg:ml-auto">
          {p.step}
          {p.menu}
        </div>
      </div>
      {quiet ? null : p.save}
      {p.runningJob && job !== null ? (
        <JobStatusLine
          key={job.id}
          job={job}
          phaseTwo={phaseTwo}
          currentOrigin={p.currentOrigin}
          segments={p.segments}
          title={p.title}
          onFinished={p.onFinished}
        />
      ) : null}
      {p.chip.findAgain || p.chip.createAgain ? (
        <div className="flex flex-wrap items-center gap-3">
          {ended !== null ? <p className="m-0 text-[0.9375rem] text-muted">{t(ended)}</p> : null}
          <Button disabled={p.actionBusy} onClick={p.chip.createAgain ? p.onCreateAgain : p.onFindAgain}>
            {p.chip.createAgain ? t('cw.createAgain') : t('cw.findAgain')}
          </Button>
        </div>
      ) : null}
      {p.actionError !== null ? <Notice kind="error">{p.actionError}</Notice> : null}
      {p.segments !== null && p.segments.length > 0 ? (
        <>
          {ride !== null ? null : <ProfileChart segments={p.segments as DraftSegment[]} title={p.title} songs={null} tall />}
          <ArrivingSongs working={ride === 'songs'}>
            <SegmentList
              segments={p.segments}
              songs={listless ? null : p.songs}
              hasList={p.hasList && !listless}
              attached={p.attached}
              canSwap={p.canSwap}
              swapping={p.swapping}
              onSwap={p.onSwap}
            />
          </ArrivingSongs>
        </>
      ) : null}
      {p.below}
    </div>
  )
}
