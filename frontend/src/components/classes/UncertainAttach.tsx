import { useCallback, useEffect, useRef, useState } from 'react'
import { listUncertainOperations, type Operation } from '../../api/jobs'
import { forgetWarning } from '../account/mowlWarning'
import { Trans, useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { Button } from '../ui/button'
import { CheckNeeded } from './CheckNeeded'
import { useDecision } from '../../hooks/useDecision'
import { isDecided, outcomeOf, type OperationOutcome } from '../../lib/operationOutcome'
import { DecisionNotice } from '../DecisionNotice'
import { Notice } from '../forms'
import { NoticeIcon } from '../NoticeIcon'
import { Loading } from '../Loading'

type Listing =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; operations: Operation[]; scope: 'job' | 'account' }

/**
 * The undecided operations of the failed job; when its own list is empty, the account's (the
 * row may still belong to an earlier job). An empty answer from both is the honest "nothing".
 */
async function readListing(
  jobId: string,
  accept?: (operation: Operation) => boolean,
): Promise<Listing> {
  const found = await listUncertainOperations(jobId)
  const own = accept === undefined ? found : found.filter(accept)
  // A caller that names the operations it handles reads the job's own list only.
  if (accept !== undefined) return { status: 'ready', operations: own, scope: 'job' }
  if (own.length > 0) return { status: 'ready', operations: own, scope: 'job' }
  const account = await listUncertainOperations()
  return { status: 'ready', operations: account, scope: 'account' }
}

/**
 * The failure `uncertain_write` (ADR 0005 section 7): classbeat asked MOWL to add the playlist
 * and did not get a clear answer. Check again, or Do it anyway. Nothing is retried on its own.
 * `onResolved` is called whenever the user can design again: a decision was made, or nothing is
 * left to decide.
 */
export function UncertainAttach({
  jobId,
  onResolved,
  accept,
  found,
}: {
  jobId: string
  onResolved: () => void
  /** What the caller has read of them already, so that this card does not come before its buttons. */
  found?: Operation[]
  /** Only these operations of the job are handled here (a song job also has Spotify writes). */
  accept?: (operation: Operation) => boolean
}) {
  const t = useT()
  const [given] = useState(found)
  const [listing, setListing] = useState<Listing>(
    given === undefined ? { status: 'loading' } : { status: 'ready', operations: given, scope: 'job' },
  )
  const [outcome, setOutcome] = useState<OperationOutcome | null>(null)
  const [confirming, setConfirming] = useState(false)
  const confirmRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // The confirm group appears below the buttons: move the focus into it for keyboard and
    // screen reader users.
    if (confirming) confirmRef.current?.focus()
  }, [confirming])

  const apply = useCallback(
    (next: Listing) => {
      setListing(next)
      // Nothing undecided is listed: the user may design again, whatever else the page says.
      if (next.status === 'ready' && next.operations.length === 0) onResolved()
    },
    [onResolved],
  )

  const load = useCallback(async () => {
    setListing({ status: 'loading' })
    try {
      apply(await readListing(jobId, accept))
    } catch {
      setListing({ status: 'error' })
    }
  }, [jobId, accept, apply])

  useEffect(() => {
    if (given !== undefined) return
    let current = true
    readListing(jobId, accept).then(
      (next) => {
        if (current) apply(next)
      },
      () => {
        if (current) setListing({ status: 'error' })
      },
    )
    return () => {
      current = false
    }
  }, [jobId, accept, apply, given])

  // After a decision the list is read again, so a decided row is gone; if that read fails the
  // decided row is dropped from what is shown.
  const refresh = async (decided: string | null) => {
    try {
      apply(await readListing(jobId, accept))
    } catch {
      if (decided === null) return
      setListing((now) =>
        now.status === 'ready'
          ? { ...now, operations: now.operations.filter((o) => o.id !== decided) }
          : now,
      )
    }
  }

  const decision = useDecision({
    onAnswer: async (which, answered) => {
      setOutcome(outcomeOf(answered, which))
      setConfirming(false)
      if (isDecided(answered)) onResolved()
      await refresh(isDecided(answered) ? answered.id : null)
    },
    onSettled: async () => {
      setConfirming(false)
      await load()
    },
    texts: { settled: 'class.attach.settled', other: 'error.generic' },
  })

  const first = listing.status === 'ready' ? listing.operations[0] : undefined
  return (
    <CheckNeeded data-testid="uncertain-attach">
      <h2 className="m-0 font-display text-xl font-bold">{t('class.attach.title')}</h2>
      <p>{t('class.attach.intro')}</p>
      <DecisionNotice
        decision={decision}
        outcome={
          outcome === null ? null : (
            <Notice kind={outcome === 'still_unsure' ? 'info' : 'success'}>
              {t(outcome === 'nothing' ? 'class.attach.absent' : `class.attach.${outcome}`)}
            </Notice>
          )
        }
      />
      {listing.status === 'loading' ? <Loading /> : null}
      {listing.status === 'error' ? (
        <>
          <Notice kind="error">{t('class.attach.loadFailed')}</Notice>
          <p className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                void load()
              }}
            >
              {t('class.tryAgain')}
            </Button>
          </p>
        </>
      ) : null}
      {listing.status === 'ready' && first === undefined && outcome === null ? (
        <div className="notice" data-kind="warning" role="status" data-testid="no-undecided">
          <NoticeIcon kind="warning" />
          <p>
            <Trans
              id="class.attach.none"
              slots={{ account: <Link to="/account">{t('class.attach.accountPage')}</Link> }}
            />
          </p>
          <p>{forgetWarning()}</p>
        </div>
      ) : null}
      {listing.status === 'ready' && listing.scope === 'account' && first !== undefined ? (
        <p className="muted" data-testid="account-scope">
          {t('class.attach.earlier')}
        </p>
      ) : null}
      {first !== undefined && !confirming ? (
        <p className="flex flex-wrap gap-2">
          <Button
            disabled={decision.busy}
            onClick={() => {
              decision.decide('check', first)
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
      ) : null}
      {first !== undefined && confirming ? (
        <div className="notice" data-kind="warning" role="group" aria-label={t('class.confirm')} tabIndex={-1} ref={confirmRef}>
          <NoticeIcon kind="warning" />
          <p>{t('class.attach.warning')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              disabled={decision.busy}
              onClick={() => {
                decision.decide('anyway', first)
              }}
            >
              {t('class.attach.addAgain')}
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
      ) : null}
    </CheckNeeded>
  )
}
