import { useCallback, useState } from 'react'
import { useT } from '../../i18n/I18n'
import { failureText } from '../../api/jobMessages'
import { listUncertainOperations, type Job, type Operation } from '../../api/jobs'
import { PICK_KIND } from '../../api/songs'
import { Link } from '../../router/Router'
import { Notice } from '../forms'
import { StartNotice } from '../StartNotice'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import { UncertainAttach } from '../classes/UncertainAttach'
import { PLAYLIST_OPERATIONS, UncertainPlaylist } from './UncertainPlaylist'
import { usePickAgain, useResume } from './useSongRestart'
import { useRead } from '../../hooks/useRead'
import { ReadFailed } from '../ReadFailed'

const isPlaylistWrite = (operation: Operation) => PLAYLIST_OPERATIONS.includes(operation.kind)
const isOtherWrite = (operation: Operation) => !isPlaylistWrite(operation)

/** What a song job that ended without a class shows: failed, stopped or expired. */
export function SongEnded({ job }: { job: Job }) {
  const t = useT()
  const uncertain = job.state === 'failed' && job.errorCategory === 'uncertain_write'
  const read = useRead(() => listUncertainOperations(job.id), job.id, uncertain)
  const operations = read.data ?? null
  const [playlistDone, setPlaylistDone] = useState(false)
  const [otherDone, setOtherDone] = useState(false)
  const onPlaylistResolved = useCallback(() => {
    setPlaylistDone(true)
  }, [])
  const onOtherResolved = useCallback(() => {
    setOtherDone(true)
  }, [])
  const playlistOps = operations?.filter(isPlaylistWrite) ?? []
  const otherOps = operations?.filter(isOtherWrite) ?? []
  // Every undecided operation of the job is decided (or none is left) before a resume is offered.
  const decided =
    operations !== null && (playlistOps.length === 0 || playlistDone) && (otherOps.length === 0 || otherDone)
  const resume = useResume(job)
  const pick = usePickAgain(job)
  const approved = job.approvedAt !== null
  const isPick = job.kind === PICK_KIND

  let title: string
  let detail: string
  let account = false
  if (job.state === 'cancelled') {
    title = t('songs.ended.stoppedTitle')
    detail = approved ? t('songs.ended.stoppedApproved') : t('songs.ended.stoppedNothing')
  } else if (job.state === 'expired') {
    title = approved ? t('songs.ended.expiredApproved') : t('songs.ended.expiredSongs')
    detail = approved ? t('songs.ended.expiredApprovedDetail') : t('songs.ended.expiredSongsDetail')
  } else {
    const text = failureText(job.errorCategory, job.kind)
    title = text.title
    detail = text.detail
    account = text.account === true
  }

  // A resume is possible only for a list that was approved (the receipt); and not while a write
  // is still undecided.
  const canResume = approved && (!uncertain || decided)
  return (
    <Card>
      {uncertain ? (
        <div className="flex flex-col gap-4">
          {operations === null && read.failure !== null ? (
            <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} message={t('songs.ended.loadFailed')} />
          ) : operations === null ? (
            <p className="m-0">{t('songs.ended.checking')}</p>
          ) : null}
          {playlistOps.length > 0 ? (
            <UncertainPlaylist operations={playlistOps} onResolved={onPlaylistResolved} />
          ) : null}
          {otherOps.length > 0 ? (
            <UncertainAttach jobId={job.id} found={otherOps} accept={isOtherWrite} onResolved={onOtherResolved} />
          ) : null}
          {operations !== null && operations.length === 0 ? (
            <Notice>{t('songs.ended.nothingLeft')}</Notice>
          ) : null}
        </div>
      ) : (
        <>
          <CardTitle>{title}</CardTitle>
          <p className="m-0 text-text">{detail}</p>
        </>
      )}
      <StartNotice start={resume.action} classId={job.classId} />
      <StartNotice start={pick.action} classId={job.classId} />
      <div className="mt-4 flex flex-wrap gap-3">
        {account ? (
          <Button asChild>
            <Link to={job.errorCategory === 'invalid_grant' ? '/account/spotify' : '/account'}>
              {job.errorCategory === 'invalid_grant' ? t('songs.ended.reconnect') : t('job.goToAccount')}
            </Link>
          </Button>
        ) : null}
        {canResume ? (
          <Button variant={account ? 'secondary' : 'primary'} disabled={resume.action.busy} onClick={resume.create}>
            {t('songs.ended.createAgain')}
          </Button>
        ) : null}
        {!approved && isPick ? (
          <Button
            variant={account ? 'secondary' : 'primary'}
            disabled={pick.action.busy}
            onClick={pick.again}
          >
            {pick.remembered ? t('songs.ended.pickAgain') : t('songs.ended.startNew')}
          </Button>
        ) : null}
        {!isPick ? (
          <Button asChild variant="secondary">
            <Link to={`/classes/${job.classId}`}>{t('songs.ended.backToClass')}</Link>
          </Button>
        ) : null}
      </div>
    </Card>
  )
}
