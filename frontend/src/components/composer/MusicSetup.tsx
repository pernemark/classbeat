import { useCallback, useEffect, useRef, useState } from 'react'
import type { MusicDecision } from '../../api/composerState'
import type { MusicSetup as Setup } from '../../hooks/composer/useMusicSetup'
import { Trans, useT } from '../../i18n/I18n'
import type { MusicGate } from '../../lib/composer/musicGate'
import { Link, useRouter } from '../../router/Router'
import { Notice, useAction } from '../forms'
import { createError } from '../newclass/createError'
import { MusicConsentCard } from './MusicConsentCard'
import { MusicQuestion } from './MusicQuestion'
import { startWithoutMusic } from './startWithoutMusic'
import { ConnectMowl } from '../connect/ConnectMowl'
import { ReadFailed } from '../ReadFailed'
import { Button } from '../ui/button'

interface Props {
  classId: string
  gate: MusicGate
  decision: MusicDecision | null
  setup: Setup
  /** The request's words, for "Continue without music". */
  words: string | null
  /** How many songs the instructor named: the only hint an undecided class can have, so "Choose it for me" needs one. */
  pinned: number
  reload: () => void
  /** "Find songs", in a class begun without MOWL: the only thing that starts its search. */
  onFind: () => void
}

/**
 * `MusicStep` in a place of its own: when MOWL was connected here, the question that asked for it goes away
 * with its button, so the focus is moved to what took its place.
 */
export function MusicSetup(props: Props) {
  const { setup } = props
  const place = useRef<HTMLDivElement>(null)
  const [asked, setAsked] = useState(false)
  const arrived = asked && setup.mowlMissing === false
  useEffect(() => {
    if (arrived) place.current?.focus()
  }, [arrived])
  const refresh = setup.refresh
  const onMowl = useCallback(() => {
    setAsked(true)
    refresh()
  }, [refresh])
  return (
    <div ref={place} tabIndex={-1} className="rounded-lg empty:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
      <MusicStep {...props} onMowl={onMowl} />
    </div>
  )
}

/**
 * What the composer workspace shows about the music while the song search waits (ADR 0038 amendment of
 * 2026-11-24, decisions 5 to 8): the question while it is undecided (also after closing and reopening, until it
 * is answered; "Decide later" only closes it for now), then, once it is decided, the way on to the search:
 * connect MOWL (ADR 0043 section 6), connect Spotify, or allow the working playlist, and in a class begun
 * without MOWL the button that starts the search. Nothing else here starts the search; the driver does, once the gate
 * is `ready`.
 */
function MusicStep({ classId, gate, decision, setup, words, pinned, reload, onFind, onMowl }: Props & { onMowl: () => void }) {
  const t = useT()
  const { navigate } = useRouter()
  const [later, setLater] = useState(false)
  const without = useAction()
  if (decision === null) return null
  // A read that brought nothing is offered again, whatever else is shown: the search waits for it.
  const unread =
    setup.failure !== null ? (
      <ReadFailed failure={setup.failure} reading={setup.reading} onRetry={setup.refresh} />
    ) : null
  if (gate === 'undecided') {
    // The question waits for Spotify's state, so "Connect Spotify" and "Continue without music" show right at once.
    if (later || setup.songs === null) return null
    const mowl = setup.mowlConnectionId
    return (
      <>
        {unread}
        <MusicQuestion
          classId={classId}
          offered={setup.offered}
          connected={setup.songs.kind !== 'needs_spotify'}
          canPick={pinned > 0}
          canStartWithout={words !== null && (mowl !== null || setup.withoutMowl)}
          mowlMissing={setup.mowlMissing === true}
          onMowl={onMowl}
          onAnswered={reload}
          onLater={() => {
            setLater(true)
            reload()
          }}
          onWithoutMusic={() => {
            if (words === null || (mowl === null && !setup.withoutMowl)) return
            void without.run(
              async () => {
                navigate(`/classes/${await startWithoutMusic(words, mowl)}`)
              },
              (error) => createError(t, error, true),
            )
          }}
          withoutError={without.error}
          withoutBusy={without.busy}
        />
      </>
    )
  }
  if (gate === 'needs_mowl') return <ConnectMowl why="connect.mowl.songs" onConnected={onMowl} />
  if (gate === 'press') {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border-2 border-solid border-text bg-surface p-4" data-testid="music-press">
        <p className="m-0 text-[0.9375rem]" role="status">
          {t('connect.mowl.press')}
        </p>
        <Button onClick={onFind}>{t('connect.mowl.find')}</Button>
      </div>
    )
  }
  if (gate === 'not_connected') {
    return (
      <Notice>
        <span data-testid="music-connect">
          <Trans id="music.needsSpotify" slots={{ link: <Link to="/account/spotify">{t('music.connectSpotify')}</Link> }} />
        </span>
      </Notice>
    )
  }
  if (gate === 'consent_missing') {
    // The card's own place is kept while the status loads, so the page does not jump when it arrives.
    if (setup.status === null) {
      if (unread !== null) return unread
      return (
        <p className="m-0 text-muted" role="status" aria-busy="true" data-testid="music-consent-loading">
          {t('common.loading')}
        </p>
      )
    }
    return (
      <MusicConsentCard
        status={setup.status}
        onChanged={() => {
          setup.refresh()
          return Promise.resolve()
        }}
      />
    )
  }
  // "Not available" is only said when it was read: an unread status gets the retry instead.
  if (gate === 'unavailable') return unread ?? <Notice>{t('start.spotify.unavailable')}</Notice>
  return unread
}
