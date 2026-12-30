import { useEffect, useRef, useState } from 'react'
import { getOperation, type Operation } from '../../api/jobs'
import {
  playlistOutcome,
  playlistOverwriteWarning,
  playlistUncertainText,
  playlistUncertainTitle,
  type PlaylistOutcome,
} from '../../api/songMessages'
import { useT } from '../../i18n/I18n'
import { useDecision } from '../../hooks/useDecision'
import { isDecided, outcomeOf } from '../../lib/operationOutcome'
import { DecisionNotice } from '../DecisionNotice'
import { Notice } from '../forms'
import { NoticeIcon } from '../NoticeIcon'
import { Button } from '../ui/button'

export const PLAYLIST_OPERATIONS: readonly string[] = ['spotify_create_playlist', 'spotify_replace_items']

function waitLeft(iso: string | null): number {
  if (iso === null) return 0
  const at = Date.parse(iso)
  return Number.isNaN(at) ? 0 : Math.max(0, at - Date.now())
}

function Panel({
  operation,
  onOver,
}: {
  operation: Operation
  /** It is decided, here or in another tab. */
  onOver: () => void
}) {
  const t = useT()
  const [outcome, setOutcome] = useState<PlaylistOutcome | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [over, setOver] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  const end = () => {
    setOver(true)
    onOver()
  }
  const decision = useDecision({
    onAnswer: (which, answered) => {
      const next = outcomeOf(answered, which)
      setOutcome(next)
      setConfirming(false)
      if (next !== 'still_unsure') end()
    },
    // The write itself may still be at work instead, or a check in another tab: then the buttons stay, and
    // nothing is called settled.
    onSettled: async (say) => {
      setConfirming(false)
      const now = await getOperation(operation.id).catch(() => undefined)
      if (now === undefined) return say('songs.uncertain.notRead')
      if (now !== null && !isDecided(now)) return say('songs.uncertain.notSettled')
      if (now?.state === 'succeeded') setOutcome('found')
      end()
    },
    texts: { settled: 'songs.uncertain.alreadySettled', other: 'common.didNotWork', running: 'songs.uncertain.mayStillRunning' },
  })
  const waiting = waitLeft(operation.actionableAt) > 0

  // The button that was pressed is gone then.
  useEffect(() => {
    if (over && (document.activeElement === null || document.activeElement === document.body)) title.current?.focus()
  }, [over])

  return (
    <div className="flex flex-col gap-3" data-testid="uncertain-playlist">
      <h2 ref={title} tabIndex={-1} className="m-0 font-display text-xl font-bold text-text">{playlistUncertainTitle()}</h2>
      {over
        ? null
        : playlistUncertainText().map((line) => (
            <p key={line} className="m-0 text-text">
              {line}
            </p>
          ))}
      {waiting && !over ? (
        <p className="m-0 text-muted" role="status">{t('songs.uncertain.waiting')}</p>
      ) : null}
      <DecisionNotice
        decision={decision}
        outcome={
          outcome === null ? null : (
            <Notice kind={outcome === 'still_unsure' ? 'info' : 'success'}>{playlistOutcome(outcome)}</Notice>
          )
        }
      />
      {over ? null : confirming ? (
        <div className="notice notice--flush flex flex-col gap-3" data-kind="warning" role="group" aria-label={t('songs.uncertain.confirm')}>
          <NoticeIcon kind="warning" />
          <p className="m-0 text-text">{playlistOverwriteWarning()}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="danger"
              disabled={decision.busy || waiting}
              onClick={() => {
                decision.decide('anyway', operation)
              }}
            >
              {t('songs.uncertain.confirmYes')}
            </Button>
            <Button
              variant="secondary"
              disabled={decision.busy}
              onClick={() => {
                setConfirming(false)
              }}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button
            disabled={decision.busy || waiting}
            onClick={() => {
              decision.decide('check', operation)
            }}
          >
            {t('songs.uncertain.checkAgain')}
          </Button>
          <Button
            variant="secondary"
            disabled={decision.busy || waiting}
            onClick={() => {
              setConfirming(true)
            }}
          >
            {t('songs.uncertain.doAnyway')}
          </Button>
        </div>
      )}
    </div>
  )
}

/**
 * The undecided writes of the final playlist (ADR 0008 section 2): Check again and Do it anyway
 * as for every external write (ADR 0005 section 7). `onResolved` fires once every operation
 * shown has been decided.
 */
export function UncertainPlaylist({
  operations,
  onResolved,
}: {
  operations: Operation[]
  onResolved: () => void
}) {
  /** Not state: two can be decided at once, each knowing only what was there when its button was pressed. */
  const decided = useRef(new Set<string>())
  return (
    <div className="flex flex-col gap-4">
      {operations.map((operation) => (
        <Panel
          key={operation.id}
          operation={operation}
          onOver={() => {
            decided.current.add(operation.id)
            if (operations.every((o) => decided.current.has(o.id))) onResolved()
          }}
        />
      ))}
    </div>
  )
}
