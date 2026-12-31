import { useRef, useState, type ReactNode } from 'react'
import type { MusicDecision } from '../../api/composerState'
import type { MusicSetup as Setup } from '../../hooks/composer/useMusicSetup'
import { useT } from '../../i18n/I18n'
import { askOf, type MusicGate } from '../../lib/composer/musicGate'
import { Link, useRouter } from '../../router/Router'
import { useStart } from '../../hooks/useStart'
import { Notice } from '../forms'
import { createError } from '../newclass/createError'
import { MusicConsentCard } from './MusicConsentCard'
import { MusicQuestion } from './MusicQuestion'
import { startWithoutMusic } from './startWithoutMusic'
import { ReadFailed } from '../ReadFailed'
import { Button } from '../ui/button'
import { UnknownNotice } from '../UnknownNotice'

/**
 * What the composer workspace shows about the music while the song search waits (ADR 0038 amendment of
 * 2026-11-24, decisions 5 to 8): the question while it is undecided (also after closing and reopening, until it
 * is answered; "Decide later" only closes it for now), then, once it is decided, the consent for the working
 * playlist. A missing connection, and the press a class begun without MOWL waits for, are the class's next
 * step (ADR 0043 section 6, `StepAction`). Nothing here starts the search; the driver does, once the gate is `ready`.
 */
export function MusicSetup({
  classId,
  gate,
  decision,
  setup,
  words,
  pinned,
  reload,
}: {
  classId: string
  gate: MusicGate
  decision: MusicDecision | null
  setup: Setup
  /** The request's words, for "Continue without music". */
  words: string | null
  /** How many songs the instructor named: the only hint an undecided class can have, so "Choose it for me" needs one. */
  pinned: number
  reload: () => void
}) {
  const t = useT()
  const { navigate } = useRouter()
  const [later, setLater] = useState(false)
  const without = useStart()
  /** The user gave another answer after "Continue without music": a late class is told of, never jumped to. */
  const wentOn = useRef(false)
  const [made, setMade] = useState<string | null>(null)
  if (decision === null) return null
  // A read that brought nothing is offered again, whatever else is shown: the search waits for it.
  const unread =
    setup.failure !== null ? (
      <ReadFailed failure={setup.failure} reading={setup.reading} onRetry={setup.refresh} />
    ) : null
  const asked = (): ReactNode => {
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
            mowlMissing={setup.mowl === 'missing'}
            onMowl={setup.refresh}
            onSend={() => {
              wentOn.current = true
            }}
            onAnswered={reload}
            onLater={() => {
              setLater(true)
              reload()
            }}
            onWithoutMusic={() => {
              if (words === null || (mowl === null && !setup.withoutMowl)) return
              wentOn.current = false
              setMade(null)
              void without.start({
                scope: `without-music.${classId}`,
                button: t('cw.music.none'),
                task: (key, listener) => startWithoutMusic(words, mowl, key, listener),
                done: (newId) => {
                  if (wentOn.current) setMade(newId)
                  else navigate(`/classes/${newId}`)
                },
                describe: (error) => createError(t, error, true),
              })
            }}
            without={without}
          />
        </>
      )
    }
    if (askOf(gate) !== null) return unread // the class's next step asks (`StepAction`)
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
  return (
    <>
      {made !== null ? (
        <UnknownNotice
          actions={
            <Button asChild variant="secondary">
              <Link to={`/classes/${made}`}>{t('songs.approval.openClass')}</Link>
            </Button>
          }
        >
          {[t('unknown.start.other')]}
        </UnknownNotice>
      ) : null}
      {asked()}
    </>
  )
}
