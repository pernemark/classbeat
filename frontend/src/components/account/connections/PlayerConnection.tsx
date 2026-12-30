import { useState } from 'react'
import {
  disconnectPlayer,
  getPlayerStatus,
  startPlayerLink,
  type PlayerStatus,
} from '../../../api/player'
import { useCheckedWrite } from '../../../hooks/useCheckedWrite'
import { useMounted } from '../../../hooks/useMounted'
import { useGuard } from '../../../auth/prompts'
import type { CatalogueKey } from '../../../i18n/en'
import { useT } from '../../../i18n/I18n'
import { goToProvider } from '../../../lib/navigation'
import { useQuery } from '../../../router/Router'
import { failureOf, type ReadFailure } from '../../../lib/readState'
import { ReadFailed } from '../../ReadFailed'
import { Notice, useAction } from '../../forms'
import { removal } from '../../player/operations'
import { WriteUnknown } from '../../WriteUnknown'
import { UncertainPlayer } from '../../player/UncertainPlayer'
import { Button } from '../../ui/button'
import { ConfirmDisconnect } from './ConfirmDisconnect'

const RESULTS: Record<string, CatalogueKey> = {
  connected: 'player.connected',
  wrong_account: 'player.result.wrong_account',
  upstream_unavailable: 'player.result.upstream_unavailable',
  rate_limited: 'player.result.rate_limited',
  link_in_progress: 'player.result.link_in_progress',
}

/** The words for the callback's `?result=`; a category this page does not know says only "not completed". */
function resultKey(result: string): CatalogueKey {
  return (Object.hasOwn(RESULTS, result) ? RESULTS[result] : undefined) ?? 'player.result.other'
}

/**
 * The body of the classbeat-player dialog (ADR 0034 sections 3 and 6). Not connected: what Connect
 * does and the button, which leaves for the player's own page (the guard asks for a recent sign-in
 * first). Connected or needing a reconnect: the status, Reconnect and Disconnect. `?result=` and
 * `?note=` are the callback's answer on `/account/player`. Nothing here shows a token or a link id.
 */
export function PlayerConnection({
  status,
  onStatus,
}: {
  status: PlayerStatus
  onStatus: (status: PlayerStatus) => void
}) {
  const t = useT()
  const guard = useGuard()
  const mounted = useMounted()
  const query = useQuery()
  const result = query.get('result')
  const [note, setNote] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [version, setVersion] = useState(0)
  const action = useAction()
  const off = useCheckedWrite({ read: getPlayerStatus, show: onStatus, sure: true })
  const busy = action.busy || off.busy
  const error = action.error ?? off.error

  // The read after a disconnect: the disconnect went through, so losing this read is not its error.
  const [unread, setUnread] = useState<ReadFailure | null>(null)
  const [rereading, setRereading] = useState(false)
  const reread = async () => {
    setRereading(true)
    await getPlayerStatus().then(
      (next) => {
        setUnread(null)
        onStatus(next)
      },
      (error: unknown) => {
        setUnread(failureOf(error))
      },
    )
    setRereading(false)
  }

  const connect = () => {
    setNote(null)
    off.clear()
    void action.run(async () => {
      const text = status.status === 'not_connected' ? 'player.connect' : 'player.reconnect'
      const url = await guard({ text }, ({ still }) => startPlayerLink(still))
      if (mounted()) goToProvider(url)
    })
  }
  const disconnect = () => {
    setConfirming(false)
    setNote(null)
    action.clear()
    void off.send((listener) => guard({ text: 'player.disconnect', destructive: true }, disconnectPlayer, listener), {
      went: (seen) => seen?.status === 'not_connected',
      done: async (answer, seen) => {
        if (seen === null) await reread()
        else setUnread(null)
        // Only the answer that ended the link says whether the player's site knows it.
        const known = answer?.disconnected === true && !answer.linkMayRemain
        setNote(t('player.disconnected') + (known ? '' : ` ${t('player.linkMayRemain')}`))
      },
    })
  }

  const connected = status.status === 'connected'
  const needsReconnect = status.status === 'needs_reconnect'
  return (
    <div className="flex flex-col gap-3" data-testid="player-connection">
      {unread !== null ? <ReadFailed failure={unread} reading={rereading} onRetry={() => void reread()} stale /> : null}
      {result !== null ? (
        <Notice kind={result === 'connected' ? 'success' : 'error'}>
          {t(resultKey(result))}
          {query.get('note') === 'old_link_may_remain' ? ` ${t('player.linkMayRemain')}` : ''}
        </Notice>
      ) : null}
      <WriteUnknown write={off}>{note ? <Notice kind="success">{note}</Notice> : null}</WriteUnknown>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <p>
        {connected
          ? t('player.dialog.connected')
          : needsReconnect
            ? t('player.dialog.reconnect')
            : t('player.dialog.intro')}
      </p>
      <p className="flex flex-wrap gap-3">
        {status.linkEnabled ? (
          <Button disabled={busy} onClick={connect}>
            {connected || needsReconnect ? t('player.reconnect') : t('player.connect')}
          </Button>
        ) : null}
        {connected || needsReconnect ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setConfirming(true)
            }}
          >
            {t('player.disconnect')}
          </Button>
        ) : null}
      </p>
      <UncertainPlayer
        keep={removal}
        version={version}
        onDecided={() => {
          setVersion((n) => n + 1)
        }}
        onChanged={() => {
          setVersion((n) => n + 1)
        }}
      />
      <ConfirmDisconnect
        open={confirming}
        title={t('player.disconnectTitle')}
        text={t('player.disconnectText')}
        yes={t('player.disconnectYes')}
        busy={busy}
        onYes={disconnect}
        onClose={() => {
          setConfirming(false)
        }}
      />
    </div>
  )
}
