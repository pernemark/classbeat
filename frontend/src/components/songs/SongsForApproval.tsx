import { useEffect, useRef, useState } from 'react'
import { getJob, type Job } from '../../api/jobs'
import { approveRefusal, type Refusal } from '../../api/songMessages'
import { approveSongs, PICK_KIND, type SongList } from '../../api/songs'
import { useT } from '../../i18n/I18n'
import { minutes, whenText } from '../../lib/songs'
import { Link } from '../../router/Router'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { Notice } from '../forms'
import { StartNotice } from '../StartNotice'
import { WriteUnknown } from '../WriteUnknown'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import { PageHeading } from '../ui/page-heading'
import { Ended, FinalActions, PickAgain, RefreshButton } from './ApprovalEnded'
import { StickyActionBar } from '../ui/sticky-action-bar'
import { CoverMosaic } from './CoverArt'
import { MusicNotAsked } from './MusicNotAsked'
import { SongRows } from './SongRows'
import { SpotifyAttribution } from './SpotifyAttribution'
import { UnsentMessage } from './UnsentMessage'
import { useNewPick } from './useNewPick'
import { useSongList } from './useSongList'
import { Loading } from '../Loading'

/** In the class workspace the list is one column under the page's own heading, and a change request stays on the class. */
export interface EmbeddedApproval {
  /** The class changed (a new pick was started, a list was replaced): read it again. */
  onChanged: () => void
}

export function SongsForApproval({
  job,
  onApproved,
  embedded,
}: {
  job: Job
  /** The approval was accepted: the job is queued again and runs its second part. */
  onApproved: (job: Job) => void
  embedded?: EmbeddedApproval
}) {
  const t = useT()
  const { load, reload } = useSongList(job)
  if (load.status === 'loading') {
    return (
      <Card>
        <Loading className="m-0">{t('songs.approval.loading')}</Loading>
      </Card>
    )
  }
  if (load.status === 'failed') {
    return (
      <Card>
        <CardTitle>{t('songs.approval.loadFailedTitle')}</CardTitle>
        <Notice kind="error">{t('songs.approval.loadFailed')}</Notice>
        <Button onClick={reload}>{t('common.tryAgain')}</Button>
      </Card>
    )
  }
  return <Approval job={job} list={load.list} onApproved={onApproved} reload={reload} embedded={embedded} />
}

function Approval({
  job,
  list,
  onApproved,
  reload,
  embedded,
}: {
  job: Job
  list: SongList
  onApproved: (job: Job) => void
  reload: () => void
  embedded: EmbeddedApproval | undefined
}) {
  const t = useT()
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  // Approving the same list twice is answered with the job as it is (`jobs/approval.py`), and the job says
  // whether it was approved.
  const approval = useCheckedWrite<Job>({ read: () => getJob(job.id) })
  const [marks, setMarks] = useState<ReadonlySet<number>>(new Set())
  const [note, setNote] = useState('')
  // The notices sit at the top of a long page, the button in the bar: bring a new one into view.
  const notices = useRef<HTMLDivElement>(null)
  const pick = useNewPick(job, list, embedded?.onChanged)
  // The class page is the place itself: no link back to it, a refresh instead.
  const classId = embedded === undefined ? job.classId : null
  const isPick = job.kind === PICK_KIND
  const shown = approval.error ?? pick.action.error
  useEffect(() => {
    if (shown !== null) notices.current?.scrollIntoView({ block: 'nearest' })
  }, [shown])

  const toggle = (position: number) => {
    setMarks((previous) => {
      const next = new Set(previous)
      if (!next.delete(position)) next.add(position)
      return next
    })
  }

  const approve = () => {
    void approval.send((listener) => approveSongs(job.id, list.id, list.contentHash, listener), {
      went: (seen) => seen.approvedAt !== null,
      done: (answer, seen) => {
        const next = answer ?? seen
        if (next !== null) onApproved(next)
      },
      describe: (error) => {
        // A refused approval is shown as it is: a superseded or expired list is never tried again.
        const found = approveRefusal(error)
        setRefusal(found)
        return found.text
      },
    })
  }

  if (list.status === 'approved') {
    return (
      <Card>
        <CardTitle>{t('songs.approval.approvedTitle')}</CardTitle>
        <p className="m-0">{t('songs.approval.approvedText')}</p>
        <Button onClick={reload}>{t('songs.approval.refresh')}</Button>
      </Card>
    )
  }
  if (list.status === 'superseded') {
    return (
      <Ended
        title={t('songs.approval.supersededTitle')}
        classId={classId}
        extra={embedded ? <RefreshButton onClick={embedded.onChanged} /> : null}
      >
        {t('songs.approval.supersededText')}
      </Ended>
    )
  }
  if (list.status === 'expired' || list.status === 'cancelled') {
    const expired = list.status === 'expired'
    return (
      <Ended
        title={expired ? t('songs.approval.expiredTitle') : t('songs.approval.stoppedTitle')}
        classId={classId}
        pick={pick}
        extra={isPick ? <PickAgain pick={pick} /> : null}
      >
        {expired ? t('songs.approval.expiredText') : t('songs.approval.stoppedText')}
      </Ended>
    )
  }

  const final = refusal?.final === true
  const replace = [...marks].sort((a, b) => a - b).map((position) => position - 1)
  // One of the two at a time: a new search stops this list, so it and an approval must not cross.
  const mayApprove = !approval.busy && !pick.action.pending
  const mayChange = !pick.action.busy && !approval.busy
  const expiry =
    list.expiresAt !== null ? (
      <p className="m-0 min-w-0 text-[0.8125rem] text-muted" data-testid="expiry">
        {t('songs.approval.expiry', { when: whenText(list.expiresAt) })}
      </p>
    ) : null
  return (
    <section
      className={embedded ? 'flex flex-col gap-5' : 'grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]'}
      aria-labelledby="songs-title"
      data-testid={embedded ? 'inline-songs' : undefined}
    >
      <div className="flex min-w-0 flex-col gap-4">
        {/* The class page says it itself, beside its Approve. */}
        {isPick && classId !== null && !final ? <UnsentMessage classId={classId} /> : null}
        <WriteUnknown write={approval} texts={{ late: 'unknown.approve.late', lost: 'unknown.approve.lost' }} params={{ button: t('songs.approval.approve') }} />
        <div ref={notices} className="flex flex-col gap-4 empty:hidden">
          {approval.error ? <Notice kind="error">{approval.error}</Notice> : null}
          <StartNotice start={pick.action} classId={job.classId} />
          {refusal?.account === true ? (
            <p className="m-0">
              <Link to="/account">{t('job.goToAccount')}</Link>
            </p>
          ) : null}
        </div>
        <header className="flex flex-col items-start gap-4 rounded-3xl border border-line bg-surface p-4 sm:flex-row sm:items-end sm:p-6">
          <CoverMosaic songs={list.songs} className={embedded ? 'size-28 shrink-0' : 'aspect-square h-auto w-[min(10rem,100%)] shrink-0 sm:size-48'} />
          <div className="flex min-w-0 flex-col gap-2">
            {/* The workspace page has its own h1 (the class title). */}
            <PageHeading
              eyebrow={embedded ? undefined : t('songs.approval.eyebrow')}
              title={t('songs.approval.heading')}
              titleId="songs-title"
              as={embedded ? 'h2' : 'h1'}
              size={embedded ? 'section' : 'page'}
              titleClassName={`break-words text-text ${embedded ? '' : 'text-3xl sm:text-4xl'}`}
            />
            <p className="m-0 text-text">
              {t('songs.approval.summary', {
                count: list.songs.length,
                total: minutes(list.totalSec),
                target: minutes(list.targetSec),
              })}
            </p>
            <SpotifyAttribution />
          </div>
        </header>
        {list.note !== '' ? <p className="m-0 text-muted">{list.note}</p> : null}
        <MusicNotAsked items={list.unmet} />
        {list.omittedNoBpm > 0 ? (
          <Notice>{t('songs.approval.omittedNoBpm', { count: list.omittedNoBpm })}</Notice>
        ) : null}
        <SongRows
          songs={list.songs}
          marks={isPick && !final ? marks : undefined}
          onToggle={isPick && !final ? toggle : undefined}
          disabled={!mayChange}
        />
        <p className="m-0 text-[0.9375rem] text-muted">{t('songs.approval.privacy')}</p>
        {final ? (
          <FinalActions refusal={refusal} classId={classId} pick={isPick ? pick : null} reload={reload} />
        ) : isPick ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="change-note" className="text-[0.9375rem] font-medium text-text">
              {t('songs.approval.noteLabel')}
            </label>
            <textarea
              id="change-note"
              className="font-sans min-h-20 edge-control rounded-md bg-bg p-3 text-text"
              maxLength={500}
              value={note}
              onChange={(e) => {
                setNote(e.target.value)
              }}
            />
            <p className="m-0 text-[0.9375rem] text-muted">{t('songs.approval.markHint')}</p>
            <div>
              <Button
                variant="secondary"
                disabled={!mayChange || replace.length === 0}
                onClick={() => {
                  pick.start(replace, note, t('songs.approval.askChanges'))
                }}
              >
                {t('songs.approval.askChanges')}
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <Button
              variant="secondary"
              disabled={!mayChange}
              onClick={() => {
                pick.start(null, '', t('songs.approval.stopAndChange'))
              }}
            >
              {t('songs.approval.stopAndChange')}
            </Button>
          </div>
        )}
      </div>
      {final ? null : embedded ? (
        // Not sticky: the workspace has its own bottom bar for saving on a phone.
        <div className="flex flex-wrap items-center gap-3" role="group" aria-label={t('songs.approval.barLabel')}>
          <Button disabled={!mayApprove} onClick={approve}>
            {t('songs.approval.approve')}
          </Button>
          {expiry}
        </div>
      ) : (
        <div className="min-w-0 lg:self-stretch">
          <StickyActionBar label={t('songs.approval.barLabel')} className="lg:rounded-3xl lg:p-5">
            {expiry}
            <Button disabled={!mayApprove} onClick={approve} className="w-full max-lg:w-auto max-lg:shrink-0">
              {t('songs.approval.approve')}
            </Button>
          </StickyActionBar>
        </div>
      )}
    </section>
  )
}
