import { useState } from 'react'
import { classReasonText, isStale } from '../../api/classMessages'
import {
  clearAllBeatOne,
  clearBeatOne,
  clearBeatOneRow,
  getClass,
  setBeatOne,
  type BeatOne,
  type BeatOneSong,
  type ClassSummary,
} from '../../api/classes'
import { connectedId } from '../../api/connections'
import type { Listener } from '../../api/deadline'
import { createRefitJob } from '../../api/jobs'
import { isGone, useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useDoubtReload } from '../../hooks/useDoubtReload'
import { useStart } from '../../hooks/useStart'
import { useT } from '../../i18n/I18n'
import { t as translate, type TFunction } from '../../i18n/t'
import { clock } from '../../lib/workout'
import { Button } from '../ui/button'
import { Notice } from '../forms'
import { NoticeIcon } from '../NoticeIcon'
import { StartNotice } from '../StartNotice'
import { WriteUnknown } from '../WriteUnknown'

// Beat-one corrections (ADR 0007 amendment "beat-one corrections", BC5): per song of the current
// version, move beat 1 earlier or later by whole beats. A change is stored at once; the version
// itself only changes when the user applies the fixes (a `refit_draft` job, no model) or asks for
// a change by chat. Titles are data, rendered as text.

const MAX_BEATS = 3

export function beatsInWords(beats: number): string {
  if (beats === 0) return translate('class.beat.asAnalysed')
  return translate(beats > 0 ? 'class.beat.later' : 'class.beat.earlier', { count: Math.abs(beats) })
}

function songName(t: TFunction, song: BeatOneSong): string {
  return song.title !== null && song.title !== '' ? song.title : t('class.beat.song', { song: song.song })
}

export function BeatOnePanel({
  summary,
  busy,
  onReload,
}: {
  summary: ClassSummary
  busy: boolean
  onReload: () => void
}) {
  const t = useT()
  const [view, setView] = useState<BeatOne>(summary.beatOne)
  // A reload of the same version (a refusal that reloads the page, say) brings a new block: the
  // panel keeps its key, so it takes the server's view here, during render (no effect).
  const [loaded, setLoaded] = useState<BeatOne>(summary.beatOne)
  if (loaded !== summary.beatOne) {
    setLoaded(summary.beatOne)
    setView(summary.beatOne)
  }
  // Every change sets or clears a value (`api/beatOneCalls.ts`). With no answer the class is read, and shown.
  const change = useCheckedWrite<BeatOne>({ read: async () => (await getClass(summary.id)).beatOne, show: setView })
  const apply = useStart()
  useDoubtReload(apply, onReload)
  const revisionId = view.revisionId

  const refused = (error: unknown) => {
    if (isStale(error)) onReload()
    return classReasonText(error)
  }
  const run = (about: string, task: (listener: Listener) => Promise<BeatOne>, went: (seen: BeatOne) => boolean, already?: (error: unknown, doubt: boolean) => boolean) => {
    void change.send(task, {
      about,
      went,
      already,
      done: (answer) => {
        if (answer !== null) setView(answer)
        else onReload()
      },
      describe: refused,
    })
  }
  const setTo = (song: BeatOneSong, beats: number) => {
    if (revisionId === null) return
    run(
      `${String(song.song)}=${String(beats)}`,
      (listener) =>
        beats === 0
          ? clearBeatOne(summary.id, song.song, revisionId, listener)
          : setBeatOne(summary.id, song.song, beats, revisionId, listener),
      (seen) => seen.revisionId === revisionId && seen.songs.some((s) => s.song === song.song && s.beats === beats),
    )
  }
  const clearRow = (rowId: string) => {
    run(
      rowId,
      (listener) => clearBeatOneRow(summary.id, rowId, listener),
      (seen) => !seen.stale.some((row) => row.id === rowId),
      (error, doubt) => doubt && isGone(error),
    )
  }
  const clearAll = () => {
    run('all', (listener) => clearAllBeatOne(summary.id, listener), (seen) => seen.stale.length === 0 && seen.songs.every((s) => s.beats === 0))
  }

  const applyFixes = () => {
    if (revisionId === null) return
    void apply.start({
      scope: `refit.${summary.id}`,
      button: t('class.beat.apply'),
      about: revisionId,
      prepare: () => connectedId('mowl'),
      task: (key, listener, connection) =>
        createRefitJob({ class_id: summary.id, base_revision_id: revisionId, mowl_connection_id: connection }, key, listener),
      done: () => {
        onReload()
      },
      describe: refused,
    })
  }

  return (
    <section
      className="panel flex w-full min-w-0 flex-col gap-3"
      aria-labelledby="beat-one-title"
      data-testid="beat-one"
    >
      <h2 id="beat-one-title" className="panel__title m-0">
        {t('class.beat.title')}
      </h2>
      <p className="m-0">
        {t('class.beat.intro')}
      </p>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {view.songs.map((song) => {
          const name = songName(t, song)
          return (
            <li
              key={song.song}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line pb-3"
              data-testid={`beat-one-song-${String(song.song)}`}
            >
              <div className="min-w-0 grow basis-48">
                <p className="m-0 font-medium">{name}</p>
                <p className="m-0 text-muted text-[0.875rem]">
                  {t('class.beat.from', { start: clock(song.start), bpm: Math.round(song.bpm) })}
                </p>
                {song.bpmChanged ? (
                  <p className="m-0 text-muted text-[0.875rem]">
                    {t('class.beat.bpmChanged')}
                  </p>
                ) : null}
                {song.estimate && song.beats === 0 ? (
                  <p className="m-0 text-muted text-[0.875rem]">
                    {t('class.beat.estimate')}
                  </p>
                ) : null}
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label={t('class.beat.group', { name })}>
                <Button
                  variant="secondary"
                  aria-label={t('class.beat.moveEarlier', { name })}
                  disabled={change.busy || song.beats <= -MAX_BEATS}
                  onClick={() => {
                    setTo(song, song.beats - 1)
                  }}
                >
                  {t('class.beat.earlierButton')}
                </Button>
                <output aria-live="polite" className="min-w-24 text-center">
                  {beatsInWords(song.beats)}
                </output>
                <Button
                  variant="secondary"
                  aria-label={t('class.beat.moveLater', { name })}
                  disabled={change.busy || song.beats >= MAX_BEATS}
                  onClick={() => {
                    setTo(song, song.beats + 1)
                  }}
                >
                  {t('class.beat.laterButton')}
                </Button>
                <Button
                  variant="ghost"
                  aria-label={t('class.beat.reset', { name })}
                  disabled={change.busy || song.beats === 0}
                  onClick={() => {
                    setTo(song, 0)
                  }}
                >
                  {t('class.beat.resetButton')}
                </Button>
              </div>
            </li>
          )
        })}
      </ol>
      <WriteUnknown write={change} />
      {change.error ? <Notice kind="error">{change.error}</Notice> : null}
      {view.stale.length > 0 ? (
        <div className="flex flex-col gap-2" data-testid="beat-one-stale">
          <p className="m-0 text-muted">
            {t('class.beat.stale')}
          </p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {view.stale.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {t('class.beat.staleRow', { song: row.song, beats: beatsInWords(row.beats) })}
                </span>
                <Button
                  variant="ghost"
                  aria-label={t('class.beat.clearAria', { song: row.song })}
                  disabled={change.busy}
                  onClick={() => {
                    clearRow(row.id)
                  }}
                >
                  {t('class.beat.clear')}
                </Button>
              </li>
            ))}
          </ul>
          <p className="m-0">
            <Button variant="secondary" disabled={change.busy} onClick={clearAll}>
              {t('class.beat.clearAll')}
            </Button>
          </p>
        </div>
      ) : null}
      {view.pending ? (
        <div className="notice" data-kind="info" role="status" data-testid="beat-one-pending">
          <NoticeIcon kind="info" />
          <p>
            {t('class.beat.pending')}
          </p>
          <p>
            <Button disabled={change.busy || apply.busy || busy} onClick={applyFixes}>
              {t('class.beat.apply')}
            </Button>
          </p>
          {busy ? <p className="muted">{t('class.waitRunning')}</p> : null}
        </div>
      ) : null}
      {busy && apply.unknown ? null : <StartNotice start={apply} classId={summary.id} />}
    </section>
  )
}
