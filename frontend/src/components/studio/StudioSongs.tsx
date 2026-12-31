import { useState } from 'react'
import type { Job } from '../../api/jobs'
import {
  actOnStudioList,
  getStudioList,
  refusalChanges,
  studioError,
  type StudioAction,
  type StudioChanges,
} from '../../api/studioSongs'
import { useT } from '../../i18n/I18n'
import { minutes } from '../../lib/songs'
import { startAgainPath } from '../../lib/startRequest'
import { Link, useRouter } from '../../router/Router'
import { Notice } from '../forms'
import { StartNotice } from '../StartNotice'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import { StudioSongRow } from './StudioSongRow'
import { StudioSpotifySync } from './StudioSpotifySync'
import { rememberStudioAction } from './studioAction'
import { useStudioDecisions } from './useStudioDecisions'
import { useRead } from '../../hooks/useRead'
import { useStart } from '../../hooks/useStart'
import { ReadFailed } from '../ReadFailed'
import { WriteUnknown } from '../WriteUnknown'
import { Loading } from '../Loading'

// The list can be changed while it waits for approval, or after it ended without one (the server
// cancels a waiting job in the same step as the action).
const CHANGEABLE: readonly string[] = ['waiting_for_approval', 'cancelled', 'expired']

const APPROVE = { late: 'unknown.approve.late', lost: 'unknown.approve.lost' } as const

/**
 * The studio's song list (ADR 0036 sections 3 and 5): SwedeBeat's duration and BPM per song, gaps,
 * every swap as original → replacement with its reason, Undo and Ask for another per swap, the
 * class's song changes against its limit, and for a suspected outage "Try again later" or "Swap
 * anyway". `job` is the `studio_songs` job that made the list.
 *
 * Approving the list starts the design: the list is approved (ADR 0008 section 5), then `studio_design`
 * is started for that version (ADR 0036 section 5) and the page follows its job. The timeline and
 * the output choice are on the class page once the design has made a version.
 */
export function StudioSongs({ job }: { job: Job }) {
  const t = useT()
  const { navigate } = useRouter()
  const revisionId = job.approvalRevisionId
  const read = useRead(
    (signal) => getStudioList(job.classId, revisionId ?? '', signal),
    `${job.classId}/${revisionId ?? ''}`,
    revisionId !== null,
  )
  const list = read.data ?? null
  const [refused, setRefused] = useState<StudioChanges | null>(null)
  const act = useStart()
  const { approved, earlier, stopped, approval, stop, design, approve, tryLater } = useStudioDecisions(job)

  if (revisionId === null) return <Notice kind="error">{t('studio.loadFailed')}</Notice>
  if (list === null) {
    return read.failure === null ? (
      <Loading>{t('studio.loading')}</Loading>
    ) : (
      <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} message={t('studio.loadFailed')} />
    )
  }

  const changeable = CHANGEABLE.includes(job.state) && !stopped && !approved
  // One kind at a time: a change of the list stops the job that an approval is about.
  const deciding = stop.busy || approval.busy || design.pending
  const busy = act.busy || deciding
  const gaps = list.songs.filter((song) => song.gap).length
  const changes = list.changes ?? refused
  const suspected = list.evidence.state === 'suspected_unavailable'

  const run = (action: StudioAction, position: number | null, button: string) => {
    void act.start({
      scope: `studio.${revisionId}`,
      button,
      task: (key, listener) => actOnStudioList(job.classId, revisionId, action, position, key, listener),
      done: (made) => {
        rememberStudioAction(made.id, action)
        navigate(`/jobs/${made.id}`)
      },
      describe: (error) => {
        setRefused(refusalChanges(error))
        return studioError(error)
      },
    })
  }

  return (
    <Card
      id="studio-songs"
      role="region"
      aria-labelledby="studio-songs-title"
      tabIndex={-1}
      className="flex flex-col gap-3"
    >
      <CardTitle id="studio-songs-title">{t('studio.title')}</CardTitle>
      <p className="m-0 text-muted" data-testid="studio-length">
        {t('studio.length', { length: minutes(list.totalSec), target: minutes(list.targetSec) })}
      </p>
      {list.note !== '' ? <p className="m-0 text-muted">{list.note}</p> : null}
      {suspected && !stopped ? (
        <div className="flex flex-col gap-3 rounded-md border border-line bg-surface p-3" data-testid="studio-suspected">
          <p className="m-0 font-medium text-text">{t('studio.suspected.title')}</p>
          <p className="m-0 text-text">{t('studio.suspected.text', { sent: list.evidence.sent })}</p>
          <p className="m-0 text-muted">{t('studio.suspected.hint')}</p>
          {changeable ? (
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" disabled={busy || act.pending} onClick={tryLater}>
                {t('studio.tryLater')}
              </Button>
              <Button disabled={busy} onClick={() => { run('swap-anyway', null, t('studio.swapAnyway')) }}>
                {t('studio.swapAnyway')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {stopped ? <Notice kind="success">{t('studio.stopped')}</Notice> : null}
      <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t('studio.list')}>
        {list.songs.map((song) => (
          <StudioSongRow
            key={song.position}
            song={song}
            disabled={busy || !changeable}
            onUndo={(position) => { run('undo', position, t('studio.undo')) }}
            onAnother={(position) => { run('another', position, t('studio.another')) }}
          />
        ))}
      </ol>
      {gaps > 0 && !suspected ? <Notice>{t('studio.gaps', { count: gaps })}</Notice> : null}
      <StudioSpotifySync classId={job.classId} revisionId={revisionId} target="working_copy" />
      <StartNotice start={act} classId={job.classId} />
      <WriteUnknown write={approval} texts={APPROVE} params={{ button: t('studio.approve') }} />
      {approval.error ? <Notice kind="error">{approval.error}</Notice> : null}
      <StartNotice
        start={design}
        classId={job.classId}
        error={design.error ? <Notice kind="error">{earlier ? design.error : `${t('studio.designFailed')} ${design.error}`}</Notice> : null}
      />
      <WriteUnknown write={stop}>{stopped ? <></> : null}</WriteUnknown>
      {stop.error ? <Notice kind="error">{stop.error}</Notice> : null}
      {changes !== null ? (
        <p className="m-0 text-muted" data-testid="studio-changes">
          {t('studio.changes', { count: changes.count, limit: changes.limit })}
        </p>
      ) : null}
      {(changeable || approved) && list.approvable && !suspected ? (
        <div className="flex flex-col gap-1">
          <p className="m-0 text-muted">{t('studio.approveHint')}</p>
          <div>
            <Button disabled={busy || design.busy || act.pending} onClick={() => { approve(revisionId, list.contentHash) }}>
              {approved ? t('studio.designRetry') : t('studio.approve')}
            </Button>
          </div>
        </div>
      ) : null}
      <p className="m-0 text-muted">{t('studio.changesNote')}</p>
      <p className="m-0 text-muted" data-testid="studio-credit">{t('studio.credit')}</p>
      <p className="m-0">
        <Link className="button button--secondary" to={startAgainPath(job.classId)}>
          {t('studio.newPick')}
        </Link>
      </p>
    </Card>
  )
}
