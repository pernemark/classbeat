import { useEffect, useRef } from 'react'
import { isSongKind } from '../../api/songs'
import { isFirstDesign } from '../../lib/classDesign'
import { useJobProgress } from '../../hooks/useJobProgress'
import { useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { Notice } from '../forms'
import { ReadFailed } from '../ReadFailed'
import { Designing } from '../jobs/Designing'
import { SongsForApproval } from '../songs/SongsForApproval'
import { Loading } from '../Loading'

/**
 * The designing state of a class with a design job and no version yet (MA3): the job's steps and
 * Stop, drawn in the class panel instead of sending the instructor to the job page. When the job
 * completes the class is read again and the new version takes this place. A job that ends any other
 * way says so here and points at the job page, which offers a new design.
 *
 * A song job (MA4) is shown the same way, and when it waits for approval the songs are listed here
 * with the existing Approve and change requests (`SongsForApproval`, one column), so the instructor
 * does not leave the class. `onChanged` reads the class again (a new pick was started, or the job is
 * gone or no longer ours to read: the page stops following it then, so nothing else would).
 */
export function DesignInPlace({
  jobId,
  onCompleted,
  onChanged,
}: {
  jobId: string
  /** `watched`: a first design that this page showed working and was on screen to see complete. */
  onCompleted: (watched: boolean) => void
  onChanged: () => void
}) {
  const t = useT()
  const { job, progress, problem, setJob, follow } = useJobProgress(jobId)
  const completed = job?.state === 'completed'
  const working = job?.state === 'queued' || job?.state === 'running'
  const worked = useRef(false)
  const told = useRef(false)
  useEffect(() => {
    if (working) worked.current = true
    if (completed && !told.current) {
      told.current = true
      onCompleted(worked.current && isFirstDesign(job.kind) && document.visibilityState === 'visible')
    }
  }, [working, completed, job?.kind, onCompleted])

  const lost = problem === 'not_found' || problem === 'signed_out'
  useEffect(() => {
    if (lost) onChanged()
    // Once per job, not per `onChanged`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lost])

  if (problem === 'not_found') return <Notice kind="error">{t('job.notFound.text')}</Notice>
  if (problem === 'signed_out') {
    return (
      <Notice kind="error">
        {t('job.signedOut.text')}{' '}
        <Link to={`/signin?return_to=${encodeURIComponent(`/jobs/${jobId}`)}`}>{t('job.signedOut.signIn')}</Link>
      </Notice>
    )
  }
  if (job === null) {
    return problem === 'failed' ? <Notice>{t('job.moment.unreachable')}</Notice> : <Loading>{t('job.moment.loading')}</Loading>
  }
  if (job.state === 'queued' || job.state === 'running') {
    return (
      <>
        {/* The job cannot be read: what is drawn stays, and reading again is safe (it starts nothing). */}
        {problem === 'failed' ? <ReadFailed failure="failed" onRetry={follow} message={t('job.dropped')} /> : null}
        <Designing job={job} progress={progress} onJob={setJob} embedded />
      </>
    )
  }
  if (completed) return <Notice>{t('ws.opening')}</Notice>
  const songs = isSongKind(job.kind)
  if (songs && job.state === 'waiting_for_approval') {
    return (
      <SongsForApproval
        job={job}
        embedded={{ onChanged }}
        onApproved={(next) => {
          setJob(next)
          follow()
        }}
      />
    )
  }
  return (
    <Notice kind="error">
      {songs ? t('ws.songsStopped') : t('ws.designStopped')} <Link to={`/jobs/${jobId}`}>{t('ws.seeJob')}</Link>
    </Notice>
  )
}
