import { useCallback, useEffect, useRef, useState } from 'react'
import { listUncertainOperations, type Operation } from '../../api/jobs'
import { playerOutcomeText, type PlayerOutcome } from '../../api/playerMessages'
import { PLAYER_REMOVE_OPERATION } from '../../api/playerSend'
import { useT } from '../../i18n/I18n'
import { CheckNeeded } from '../classes/CheckNeeded'
import { DecisionNotice } from '../DecisionNotice'
import { Notice } from '../forms'
import { Button } from '../ui/button'
import { useDecision } from '../../hooks/useDecision'
import { outcomeOf } from '../../lib/operationOutcome'
import { failureOf, type ReadFailure } from '../../lib/readState'
import { ReadFailed } from '../ReadFailed'
import { NoticeIcon } from '../NoticeIcon'

function Panel({
  operation,
  onDecided,
  onChanged,
}: {
  operation: Operation
  onDecided: () => void
  onChanged: () => void
}) {
  const t = useT()
  const which = operation.kind === PLAYER_REMOVE_OPERATION ? 'remove' : 'send'
  const [outcome, setOutcome] = useState<PlayerOutcome | null>(null)
  const [confirming, setConfirming] = useState(false)
  const decision = useDecision({
    onAnswer: (button, answered) => {
      const next = outcomeOf(answered, button)
      setOutcome(next)
      setConfirming(false)
      if (next !== 'still_unsure') onDecided()
    },
    onSettled: () => {
      setConfirming(false)
      onChanged()
    },
    texts: { settled: 'class.write.settled', other: 'error.generic' },
  })
  const confirmRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (confirming) confirmRef.current?.focus()
  }, [confirming])

  return (
    <div className="flex flex-col gap-3" data-testid="uncertain-player" data-kind={which}>
      <h3>{t(`player.write.${which}.title`)}</h3>
      <p>{t(`player.write.${which}.text`)}</p>
      <DecisionNotice
        decision={decision}
        outcome={
          outcome === null ? null : (
            <Notice kind={outcome === 'still_unsure' ? 'info' : 'success'}>
              {playerOutcomeText(operation.kind, outcome)}
            </Notice>
          )
        }
      />
      {!confirming ? (
        <p className="flex flex-wrap gap-2">
          <Button
            disabled={decision.busy}
            onClick={() => {
              decision.decide('check', operation)
            }}
          >
            {t('class.checkAgain')}
          </Button>
          <Button
            variant="secondary"
            disabled={decision.busy}
            onClick={() => {
              setConfirming(true)
            }}
          >
            {t('class.doItAnyway')}
          </Button>
        </p>
      ) : (
        <div className="notice" data-kind="warning" role="group" aria-label={t('class.confirm')} tabIndex={-1} ref={confirmRef}>
          <NoticeIcon kind="warning" />
          <p>{t(`player.write.confirm.${which}`)}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              disabled={decision.busy}
              onClick={() => {
                decision.decide('anyway', operation)
              }}
            >
              {t(`player.write.yes.${which}`)}
            </Button>
            <Button
              variant="secondary"
              disabled={decision.busy}
              onClick={() => {
                setConfirming(false)
              }}
            >
              {t('class.cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * The player's undecided operations that `keep` selects (ADR 0034 sections 5 and 6): a send of one
 * class, or the removal a class's deletion made. Nothing is sent again on its own: Check again asks
 * the player, and Do it anyway only says it did not arrive. `version` changes whenever the list must
 * be read again.
 */
export function UncertainPlayer({
  keep,
  version,
  onDecided,
  onChanged,
}: {
  keep: (operation: Operation) => boolean
  version: number
  /** A decision was made or a check found the truth. */
  onDecided: () => void
  onChanged: () => void
}) {
  const t = useT()
  const [operations, setOperations] = useState<Operation[] | null>(null)
  const [failed, setFailed] = useState<ReadFailure | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [round, setRound] = useState(0)
  const reread = useCallback(() => {
    setRound((n) => n + 1)
    onChanged()
  }, [onChanged])
  const keepRef = useRef(keep)
  useEffect(() => {
    keepRef.current = keep
  })

  useEffect(() => {
    let current = true
    listUncertainOperations().then(
      (all) => {
        if (!current) return
        setFailed(null)
        setRetrying(false)
        setOperations(all.filter(keepRef.current))
      },
      (error: unknown) => {
        if (!current) return
        setFailed(failureOf(error))
        setRetrying(false)
      },
    )
    return () => {
      current = false
    }
  }, [version, round])

  if (failed !== null && operations === null) {
    const retry = () => {
      setRetrying(true)
      setRound((n) => n + 1)
    }
    return <ReadFailed failure={failed} reading={retrying} onRetry={retry} message={t('class.write.loadFailed')} />
  }
  if (operations === null || operations.length === 0) return null
  return (
    <CheckNeeded aria-labelledby="undecided-player-title" data-testid="undecided-player">
      <h2 id="undecided-player-title" className="m-0 font-display text-xl font-bold">
        {t('player.write.heading')}
      </h2>
      {operations.map((operation) => (
        <Panel
          key={operation.id}
          operation={operation}
          onDecided={() => {
            onDecided()
            setRound((n) => n + 1)
          }}
          onChanged={reread}
        />
      ))}
    </CheckNeeded>
  )
}
