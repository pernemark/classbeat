import { useState, type ReactNode } from 'react'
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
import { RideProvider } from '../ride/RideProvider'
import { RideStage } from '../ride/RideStage'
import { Button } from '../ui/button'
import { RollingNumber } from '../ui/rolling-number'
import { FitTitle } from '../ui/fit-title'
import { JobStatusLine } from './JobStatusLine'
import { SegmentList } from './SegmentList'
import { StateChip } from './StateChip'

export interface ClassColumnProps {
  summary: ClassSummary
  title: string
  chip: WorkspaceChip & { state: Parameters<typeof StateChip>[0]['state'] }
  segments: readonly DraftSegment[] | null
  songs: readonly Song[] | null
  /** The version shown: another one stops a rehearsal. */
  version: string
  /** The songs that belong to that version, for the light above the ride. */
  rideSongs: readonly Song[] | null
  hasList: boolean
  /** What changes the parts, under Rehearse (`PartTools`). */
  tools: ReactNode
  /** The class before the last change, dotted behind the ride. */
  ghost: readonly DraftSegment[] | null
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
  // Where the running song search puts its slots and its status: beside the one ride of this column.
  const [slots, setSlots] = useState<HTMLElement | null>(null)
  const [status, setStatus] = useState<HTMLElement | null>(null)
  const [light, setLight] = useState<HTMLElement | null>(null)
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
    <div className="flex min-w-0 flex-col gap-2 lg:gap-4">
      {/* The title has the column's width to itself; the state and the actions are the line under it. */}
      <FitTitle title={p.title}>
        <h1 className="title-fit m-0 font-display text-3xl font-extrabold break-words">{p.title}</h1>
      </FitTitle>
      <div className="flex items-start justify-between gap-3 lg:flex-wrap">
        {/* The length, then the state, on one row beside the menu: a long state takes two lines inside its chip, so the
            ride under it never moves. From 1024 px the step goes under it only when 12rem are not left for the state. */}
        <div className="flex min-h-11 min-w-0 items-center gap-2 max-[18rem]:flex-wrap lg:flex-1 lg:basis-48" data-testid="class-state">
          {seconds > 0 ? <span className="shrink-0 whitespace-nowrap text-muted"><RollingNumber value={seconds} format={lengthLabel} /></span> : null}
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
          place={ride === 'songs' && p.segments !== null && p.segments.length > 0 ? { slots, status, light } : null}
          onFinished={p.onFinished}
        />
      ) : null}
      {p.chip.findAgain || p.chip.createAgain ? (
        <div className="flex flex-wrap items-center gap-3">
          {ended !== null ? <p className="m-0 text-[0.9375rem] text-muted">{t(ended)}</p> : null}
          <Button data-screen-only="" disabled={p.actionBusy} onClick={p.chip.createAgain ? p.onCreateAgain : p.onFindAgain}>
            {p.chip.createAgain ? t('cw.createAgain') : t('cw.findAgain')}
          </Button>
        </div>
      ) : null}
      {p.actionError !== null ? <Notice kind="error">{p.actionError}</Notice> : null}
      {p.segments !== null && p.segments.length > 0 ? (
        <RideProvider version={p.version} ghost={p.ghost} segments={p.segments as DraftSegment[]} songs={listless ? null : p.rideSongs} songsComing={ride === 'songs' ? setLight : null} title={p.title}>
          <RideStage tools={p.tools}>
            <ProfileChart segments={p.segments as DraftSegment[]} title={p.title} songs={null} tall under={ride === 'songs' ? <div ref={setSlots} /> : undefined} />
            {ride === 'songs' ? <div ref={setStatus} className="flex flex-col gap-3 text-[0.9375rem] text-muted" /> : null}
          </RideStage>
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
        </RideProvider>
      ) : null}
      {p.below}
    </div>
  )
}
