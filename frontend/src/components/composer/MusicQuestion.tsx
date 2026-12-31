import { useState } from 'react'
import { getClass } from '../../api/classes'
import { ApiError } from '../../api/client'
import type { MusicDecision } from '../../api/composerState'
import { musicAnswerBody, putMusicAnswer, type MusicAnswer } from '../../api/musicAnswer'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import type { Start } from '../../hooks/useStart'
import { Trans, useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { Notice } from '../forms'
import { StartNotice } from '../StartNotice'
import { WriteUnknown } from '../WriteUnknown'
import { MusicTagRow } from '../start/MusicTagRow'
import { NO_TAGS, attachedPlaylists, togglePlaylist, type PlaylistTag } from '../start/musicTags'
import { TextInput } from '../newclass/inputs'
import { StyleChips } from '../newclass/StylePicker'
import { Button } from '../ui/button'
import { ConnectMowl } from '../connect/ConnectMowl'
import { musicAnswerError } from './musicAnswerError'

/** The longest note the server takes (`PUT /api/classes/{id}/music`). */
const MAX_NOTE = 200

type Mode = 'describe' | 'playlists' | null

/** The class holds this answer. "Decide later" leaves it undecided. */
const holds = (decision: MusicDecision | null, { choice }: MusicAnswer) =>
  choice === 'later' ? decision?.state === 'undecided' : decision?.state === 'decided' && decision.choice === choice

/**
 * The music question beside the sketch (ADR 0038 amendment of 2026-11-24, decision 5), shown while the class's
 * music is undecided. Every answer is stored on the class and starts nothing: the song search waits for the
 * answer, Spotify and the consent. Without Spotify the options stay, with a link to connect it.
 * "Continue without music" is always offered (#1543: no flag hides it); it starts once the request's words and
 * the MOWL connection are known.
 *
 * Songs are never picked without a hint (#1538, owner rule 2026-11-26): "Choose it for me" is offered only
 * when the reading has one (`canPick`: the songs the instructor named). Without one the answers are styles
 * and a typed style (`StyleChips`), the instructor's playlists or "No music"; the server refuses a hint-less
 * pick (`music_unanswered`) all the same.
 */
export function MusicQuestion({
  classId,
  offered,
  connected,
  canPick,
  canStartWithout,
  onSend,
  onAnswered,
  onLater,
  onWithoutMusic,
  without,
  mowlMissing = false,
  onMowl,
}: {
  classId: string
  offered: readonly PlaylistTag[]
  /** Spotify is connected (or not yet known): false shows the connect link. */
  connected: boolean
  /** The reading has a hint of what to play (a song the instructor named): "Choose it for me" is offered. */
  canPick: boolean
  /** The request's words and a MOWL connection are known, so "Continue without music" can start. */
  canStartWithout: boolean
  /** An answer is sent: a class without music, asked for before, is no longer waited for. */
  onSend: () => void
  /** The answer was stored: read the class again. */
  onAnswered: () => void
  /** "Decide later" was stored: close the card for now. */
  onLater: () => void
  onWithoutMusic: () => void
  /** The start of the class without music. */
  without: Start
  /** No MOWL connection: the playlists are listed through it, so that answer asks for it first. */
  mowlMissing?: boolean
  onMowl?: () => void
}) {
  const t = useT()
  const write = useCheckedWrite({ read: () => getClass(classId) })
  const [mode, setMode] = useState<Mode>(null)
  const [note, setNote] = useState('')
  const [tags, setTags] = useState(NO_TAGS)

  const send = (answer: MusicAnswer) => {
    onSend()
    void write.send((listener) => putMusicAnswer(classId, answer, listener), {
      about: JSON.stringify(musicAnswerBody(answer)),
      went: (seen) => holds(seen.composer.musicDecision, answer),
      // The search has started: with the answer that got no reply, since nothing starts without one.
      already: (error, doubt) => doubt && error instanceof ApiError && error.reason === 'music_fixed',
      done: () => {
        if (answer.choice === 'later') onLater()
        else onAnswered()
      },
      describe: (error) => musicAnswerError(t, error),
      whileShown: true, // back on the page, another answer may be given: a late one would replace it
    })
  }
  const chosen = attachedPlaylists(tags)
  const busy = write.busy || without.busy
  return (
    <section aria-label={t('cw.music.title')} data-testid="music-question" className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-4">
      <p className="m-0 text-[0.9375rem]">{t('cw.music.question')}</p>
      {!connected ? (
        <p className="m-0 text-[0.9375rem] text-muted" data-testid="music-needs-spotify">
          <Trans id="music.needsSpotify" slots={{ link: <Link to="/account/spotify">{t('music.connectSpotify')}</Link> }} />
        </p>
      ) : null}
      <div role="group" aria-label={t('cw.music.answers')} className="flex flex-wrap gap-2">
        {canPick ? (
          <Button
            disabled={busy}
            onClick={() => {
              send({ choice: 'pick' })
            }}
          >
            {t('cw.music.pick')}
          </Button>
        ) : null}
        <Button
          variant={canPick ? 'secondary' : 'primary'}
          disabled={busy}
          aria-expanded={mode === 'describe'}
          onClick={() => {
            setMode(mode === 'describe' ? null : 'describe')
          }}
        >
          {t('cw.music.describe')}
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          aria-expanded={mode === 'playlists'}
          onClick={() => {
            setMode(mode === 'playlists' ? null : 'playlists')
          }}
        >
          {t('cw.music.playlists')}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            send({ choice: 'later' })
          }}
        >
          {t('cw.music.later')}
        </Button>
      </div>
      {mode === 'describe' ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (note.trim() !== '') send({ choice: 'describe', note })
          }}
        >
          <StyleChips value={note} max={MAX_NOTE} onChange={setNote} />
          <TextInput
            label={t('cw.music.note.label')}
            placeholder={t('cw.music.note.placeholder')}
            maxLength={MAX_NOTE}
            value={note}
            onChange={(e) => {
              setNote(e.target.value)
            }}
          />
          <Button type="submit" disabled={busy || note.trim() === ''} className="self-start">
            {t('cw.music.note.send')}
          </Button>
        </form>
      ) : null}
      {mode === 'playlists' && mowlMissing ? <ConnectMowl why="connect.mowl.playlists" onConnected={onMowl} /> : null}
      {mode === 'playlists' && !mowlMissing ? (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-[0.875rem] text-muted">{t('cw.music.playlists.hint')}</p>
          <MusicTagRow
            offered={offered}
            tags={tags}
            noMusicOffered={false}
            onTogglePlaylist={(tag) => {
              setTags(togglePlaylist(tags, tag))
            }}
            onToggleNone={() => undefined}
          />
          <Button
            disabled={busy || chosen.length === 0}
            className="self-start"
            onClick={() => {
              send({ choice: 'playlists', playlistIds: chosen.map((tag) => tag.id) })
            }}
          >
            {t('cw.music.playlists.send')}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-col items-start gap-1">
        <Button variant="secondary" disabled={busy || !canStartWithout} onClick={onWithoutMusic}>
          {t('cw.music.none')}
        </Button>
      </div>
      <WriteUnknown write={write} />
      {write.error !== null ? <Notice kind="error">{write.error}</Notice> : null}
      <StartNotice start={without} />
    </section>
  )
}
