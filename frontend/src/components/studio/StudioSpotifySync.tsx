import { useEffect, useState } from 'react'
import { ApiError } from '../../api/client'
import { getSpotifySync, syncAgain, type SyncStatus, type SyncTarget } from '../../api/spotifySync'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { failureOf, type ReadFailure } from '../../lib/readState'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { Notice } from '../forms'
import { ReadFailed } from '../ReadFailed'
import { WriteUnknown } from '../WriteUnknown'
import { Button } from '../ui/button'

// How often a pending sync is read again (a sync is a few Spotify requests).
const POLL_MS = 3000

const DETAILS: Partial<Record<string, CatalogueKey>> = {
  superseded: 'studio.sync.detail.superseded',
  not_connected: 'studio.sync.detail.not_connected',
  needs_reconnect: 'studio.sync.detail.not_connected',
  account_changed: 'studio.sync.detail.not_connected',
  consent_missing: 'studio.sync.detail.consent_missing',
  pool_missing: 'studio.sync.detail.pool_missing',
  rate_limited: 'studio.sync.detail.rate_limited',
  interrupted: 'studio.sync.detail.interrupted',
}
// The final playlist's own words where the working playlist's would not fit.
const FINAL_DETAILS: Partial<Record<string, CatalogueKey>> = {
  superseded: 'studio.sync.detail.final.superseded',
  consent_missing: 'studio.sync.detail.final.consent_missing',
  pool_missing: 'studio.sync.detail.final.pool_missing',
}

/**
 * One revision's Spotify sync state (ADR 0036 section 9): the working playlist following a studio
 * song list, or the final playlist of an approved draft. `synced`, `pending` (read again until it
 * settles) or `failed` with "Sync again" (the server shows a `pending` row that no job can still
 * write as `failed`, `interrupted`, so it never polls for good). Nothing is shown for a revision with no state; a
 * first read that brought nothing says so, since "Sync again" may be behind it. A failure here never stops the SwedeBeat outputs or the approval of the list.
 */
export function StudioSpotifySync({ classId, revisionId, target }: { classId: string; revisionId: string; target: SyncTarget }) {
  const t = useT()
  const [status, setStatus] = useState<{ key: string; value: SyncStatus | null } | null>(null)
  const [failure, setFailure] = useState<{ key: string; why: ReadFailure } | null>(null)
  const [round, setRound] = useState(0)
  /** The round whose read has ended, either way. */
  const [ended, setEnded] = useState(-1)
  const key = `${classId}/${revisionId}/${target}`
  const show = (value: SyncStatus | null) => { setStatus({ key, value }) }
  // Only a failed sync can be started again (`studio_sync.py`), so a repeat never starts two.
  const again = useCheckedWrite<SyncStatus | null>({
    read: async () => (await getSpotifySync(classId, revisionId))?.[target] ?? null,
    show,
    holdBack: 'left',
  })
  const shown = status?.key === key ? status.value : null

  useEffect(() => {
    const abort = new AbortController()
    getSpotifySync(classId, revisionId, abort.signal).then(
      (view) => {
        if (abort.signal.aborted) return
        setStatus({ key, value: view === null ? null : view[target] })
        setFailure(null)
        setEnded(round)
      },
      (error: unknown) => {
        // A failed read keeps what was shown; the next round reads again.
        if (abort.signal.aborted) return
        setFailure({ key, why: failureOf(error) })
        setEnded(round)
      },
    )
    return () => {
      abort.abort()
    }
  }, [classId, revisionId, target, key, round])

  const pending = shown?.state === 'pending'
  // The next read waits for this one's end: a new round aborts an open read, so a slow server would never be heard.
  const settled = ended === round
  useEffect(() => {
    if (!pending || !settled) return
    const timer = window.setTimeout(() => { setRound((n) => n + 1) }, POLL_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [pending, settled, round])

  if (status?.key !== key && failure?.key === key) {
    return <ReadFailed failure={failure.why} reading={!settled} onRetry={() => { setRound((n) => n + 1) }} />
  }
  if (shown === null) return null

  const press = () => {
    void again.send((listener) => syncAgain(classId, revisionId, target, listener), {
      went: (seen) => seen?.state !== 'failed',
      // Already started (a second press, another tab): read the state as it is.
      already: (error) => error instanceof ApiError && error.reason === 'not_failed',
      done: (_, seen) => {
        if (seen === null) show({ state: 'pending', detail: null })
        setRound((n) => n + 1)
      },
      describe: () => t('studio.sync.againFailed'),
    })
  }

  const detail =
    shown.detail === null
      ? null
      : ((target === 'final' ? FINAL_DETAILS[shown.detail] : undefined) ?? DETAILS[shown.detail] ?? 'studio.sync.detail.other')
  return (
    <div className="flex flex-col gap-2" data-testid={`studio-sync-${target}`}>
      <p className="m-0 text-text">
        <span className="font-medium">{t(target === 'final' ? 'studio.sync.final' : 'studio.sync.working_copy')}</span>
        {': '}
        <span data-testid={`studio-sync-${target}-state`}>{t(`studio.sync.state.${shown.state}`)}</span>
      </p>
      {shown.state === 'failed' ? (
        <>
          {detail !== null ? <p className="m-0 text-muted">{t(detail)}</p> : null}
          <p className="m-0 text-muted">{t('studio.sync.notBlocking')}</p>
          <div>
            <Button variant="secondary" disabled={again.busy} onClick={press}>
              {t('studio.sync.again')}
            </Button>
          </div>
        </>
      ) : null}
      <WriteUnknown write={again} />
      {again.error ? <Notice kind="error">{again.error}</Notice> : null}
    </div>
  )
}
