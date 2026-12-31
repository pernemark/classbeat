import { useState } from 'react'
import type { ClassSummary } from '../../api/classes'
import { startError } from '../../api/songMessages'
import { createReviseSongsJob, getSongList } from '../../api/songs'
import { useT } from '../../i18n/I18n'
import { currentConnectionIds, isNotConnected } from '../../lib/songs'
import { useRouter } from '../../router/Router'
import { Notice } from '../forms'
import { StartNotice } from '../StartNotice'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import { SongRows } from './SongRows'
import { useRead } from '../../hooks/useRead'
import { useStart } from '../../hooks/useStart'
import { ReadFailed } from '../ReadFailed'
import { Loading } from '../Loading'

const MAX_REQUEST = 2000
/** The id of the panel: "Change songs" in the chat's answer to a songs-only request scrolls here. */
export const CHANGE_SONGS_ID = 'change-songs'

/**
 * Change songs (ADR 0008 section 6): for a class whose songs Claude picked, mark the songs to
 * replace (or all of them), say what is wanted, and start a `revise_songs` job from the current
 * version. The new list comes back for approval like the first one.
 */
export function ChangeSongs({ summary }: { summary: ClassSummary }) {
  const t = useT()
  const revisionId = summary.songs.revisionId
  const [marks, setMarks] = useState<ReadonlySet<number>>(new Set())
  const [request, setRequest] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const action = useStart()
  const { navigate } = useRouter()
  // A soundless class has no songs to change (#530).
  const eligible = !summary.soundless && summary.songs.state === 'approved' && revisionId !== null

  const read = useRead(
    (signal) => getSongList(summary.id, revisionId ?? '', signal),
    `${summary.id}/${revisionId ?? ''}`,
    eligible,
  )
  const list = read.data ?? null

  if (!eligible) return null
  const base = summary.currentRevisionId
  const busy = summary.openJob !== null
  const toggle = (position: number) => {
    setMarks((previous) => {
      const next = new Set(previous)
      if (!next.delete(position)) next.add(position)
      return next
    })
  }

  const submit = (all: boolean) => {
    const text = request.trim()
    if (text === '') {
      setProblem(t('songs.change.writeRequest'))
      return
    }
    if (text.length > MAX_REQUEST) {
      setProblem(t('songs.change.tooLong', { max: MAX_REQUEST }))
      return
    }
    if (!all && marks.size === 0) {
      setProblem(t('songs.change.markSongs'))
      return
    }
    setProblem(null)
    if (base === null) return
    const replace = all ? ('all' as const) : [...marks].sort((a, b) => a - b).map((p) => p - 1)
    void action.start({
      scope: `songs.${summary.id}.${base}`,
      button: all ? t('songs.change.all') : t('songs.change.marked'),
      prepare: currentConnectionIds,
      task: (key, listener, ids) =>
        createReviseSongsJob(
          {
            class_id: summary.id,
            base_revision_id: base,
            replace,
            request: text,
            mode: 'pick',
            mowl_connection_id: ids.mowl,
            spotify_connection_id: ids.spotify,
          },
          key,
          listener,
        ),
      done: (job) => {
        navigate(`/jobs/${job.id}`)
      },
      describe: (error) => (isNotConnected(error) ? t('songs.change.notConnected') : startError(error)),
    })
  }

  return (
    <Card
      id={CHANGE_SONGS_ID}
      tabIndex={-1}
      className="flex scroll-mt-4 flex-col gap-3"
      aria-labelledby="change-songs-title"
      role="region"
    >
      <CardTitle id="change-songs-title">{t('songs.change.title')}</CardTitle>
      {busy ? <p className="m-0 text-muted">{t('songs.change.wait')}</p> : null}
      {list === null && read.failure !== null ? (
        <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} message={t('songs.change.loadFailed')} />
      ) : null}
      {list === null && read.failure === null ? <Loading className="m-0 text-muted">{t('songs.change.loading')}</Loading> : null}
      {list !== null ? (
        <>
          <p className="m-0 text-muted">
            {t('songs.change.intro')}
          </p>
          <SongRows songs={list.songs} marks={marks} onToggle={toggle} disabled={busy || action.busy} />
          <label htmlFor="songs-request" className="text-[0.9375rem] font-medium text-text">
            {t('songs.change.different')}
          </label>
          <textarea
            id="songs-request"
            className="font-sans min-h-20 edge-control rounded-md bg-bg p-3 text-text"
            maxLength={MAX_REQUEST}
            value={request}
            onChange={(e) => {
              setRequest(e.target.value)
            }}
          />
          {problem !== null ? <Notice kind="error">{problem}</Notice> : <StartNotice start={action} classId={summary.id} />}
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={busy || action.busy}
              onClick={() => {
                submit(false)
              }}
            >
              {t('songs.change.marked')}
            </Button>
            <Button
              variant="secondary"
              disabled={busy || action.busy}
              onClick={() => {
                submit(true)
              }}
            >
              {t('songs.change.all')}
            </Button>
          </div>
        </>
      ) : null}
    </Card>
  )
}
