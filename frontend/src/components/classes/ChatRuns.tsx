import { useEffect, useRef, useState } from 'react'
import type { ClassMessage } from '../../api/classes'
import {
  retryLabel,
  reviseFailureText,
  songsOnlyChange,
  songsOnlyOwnPlaylist,
  songsOnlyPickPending,
  musicOnlySoundless,
  stageLabel,
} from '../../api/jobMessages'
import { cancelJob, getJob, isTerminal } from '../../api/jobs'
import { useT } from '../../i18n/I18n'
import { useJobProgress } from '../../hooks/useJobProgress'
import { useRead } from '../../hooks/useRead'
import { ReadFailed } from '../ReadFailed'
import { Link } from '../../router/Router'
import { Notice, useAction } from '../forms'
import { BeatBars } from '../ui/beat-bars'
import { Button } from '../ui/button'
import { UncertainAttach } from './UncertainAttach'

/** Where the class's songs stand, for the answer to a request that only asks for other songs. */
export type SongsWay = 'change' | 'own' | 'pending' | 'soundless'

/** The live progress of the class's running change, from the job's events. */
export function ReviseRun({ jobId, onFinished }: { jobId: string; onFinished: () => void }) {
  const t = useT()
  const { job, progress, problem, setJob } = useJobProgress(jobId)
  const action = useAction()
  const over = job !== null && isTerminal(job.state)
  const finished = useRef(false)
  useEffect(() => {
    if (over && !finished.current) {
      finished.current = true
      onFinished()
    }
  }, [over, onFinished])

  if (problem === 'not_found') return <Notice>{t('class.chat.noLonger')}</Notice>
  const stopping = job?.cancelRequested === true || progress.cancelRequested
  const stop = () => {
    void action.run(async () => {
      setJob(await cancelJob(jobId))
    })
  }
  return (
    <div className="chat__run" role="status" aria-live="polite" data-testid="revise-progress">
      {problem === 'failed' ? <p>{t('class.runDropped')}</p> : null}
      {stopping ? (
        <p>{t('class.runStopping')}</p>
      ) : progress.retry !== null ? (
        <p>{retryLabel(progress.retry)}</p>
      ) : job === null || (job.state === 'queued' && progress.stage === null) ? (
        <p>
          <BeatBars />
          {t('class.runWaiting')}
        </p>
      ) : (
        <p>
          <BeatBars />
          {stageLabel(progress.stage ?? job.stage)}…
        </p>
      )}
      {progress.operation === 'pending' ? <p>{t('class.chat.addingPlaylist')}</p> : null}
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      <button
        type="button"
        className="button button--secondary"
        disabled={action.busy || stopping || over}
        onClick={stop}
      >
        {t('class.chat.stop')}
      </button>
    </div>
  )
}

/** What became of a request that got no answer: the job's failure, in plain words. */
export function Unanswered({
  message,
  latest,
  songs,
  onChangeSongs,
  onReload,
}: {
  message: ClassMessage
  latest: boolean
  /** Reads the class and its conversation again (a completed job's answer may not be in the list yet). */
  onReload: () => void
  /** Opens the Change songs panel (the workspace switches to the Class tab first on a phone). */
  onChangeSongs: () => void
  /** Where the class's songs stand: Change songs is there, a playlist of the user's own, or a pick not done. */
  songs: SongsWay
}) {
  const t = useT()
  const canChangeSongs = songs === 'change'
  const [resolved, setResolved] = useState(false)
  const jobId = message.jobId
  const reloaded = useRef(false)
  const read = useRead((signal) => getJob(jobId ?? '', signal), jobId ?? '', latest && jobId !== null)
  const job = read.data ?? null
  const completed = job?.state === 'completed'
  // A completed job has an answer: the list was read before it was written (#1519). Read it once more.
  useEffect(() => {
    if (!completed || reloaded.current) return
    reloaded.current = true
    onReload()
  }, [completed, onReload])

  if (!latest || jobId === null) {
    return <p className="chat__outcome muted">{t('class.chat.unfinished')}</p>
  }
  // Not read yet is not "did not finish": nothing is claimed about a job that gave no answer.
  if (job === null && read.failure !== null) {
    return <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} />
  }
  if (job === null) return <p className="chat__outcome muted">{t('class.chat.checking')}</p>
  if (job.state === 'failed' && job.errorCategory === 'uncertain_write') {
    return (
      <div className="chat__outcome">
        <UncertainAttach
          jobId={job.id}
          onResolved={() => {
            setResolved(true)
          }}
        />
        {resolved ? <p>{t('class.chat.askAgain')}</p> : null}
      </div>
    )
  }
  if (job.state === 'failed' && job.errorCategory === 'use_change_songs') {
    return (
      <div className="chat__outcome" role="status" data-testid="use-change-songs">
        <p>
          {songs === 'change'
            ? songsOnlyChange()
            : songs === 'soundless'
              ? musicOnlySoundless()
              : songs === 'own'
                ? songsOnlyOwnPlaylist()
                : songsOnlyPickPending()}
        </p>
        {canChangeSongs ? (
          <Button
            variant="secondary"
            onClick={onChangeSongs}
          >
            {t('class.chat.changeSongs')}
          </Button>
        ) : null}
      </div>
    )
  }
  if (job.state === 'failed') {
    const sentence = reviseFailureText(job.errorCategory, songs === 'soundless')
    return (
      <p className="chat__outcome" role="alert">
        {sentence}{' '}
        {job.errorCategory === 'not_connected' ||
        job.errorCategory === 'needs_reconnect' ||
        job.errorCategory === 'key_unavailable' ||
        job.errorCategory === 'decrypt_failed' ? (
          <Link to="/account">{t('class.goToAccount')}</Link>
        ) : null}
      </p>
    )
  }
  if (job.state === 'cancelled' || job.state === 'expired') {
    return <p className="chat__outcome muted">{t('class.chat.stopped')}</p>
  }
  // A completed job is not a failure: its answer is being read (the reload above), never "did not finish".
  if (job.state === 'completed') return <p className="chat__outcome muted">{t('class.chat.checking')}</p>
  return <p className="chat__outcome muted">{t('class.chat.unfinished')}</p>
}
