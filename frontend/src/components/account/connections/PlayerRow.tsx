import { lazy, Suspense, useState } from 'react'
import { PLAYER_PATH, getPlayerStatus } from '../../../api/player'
import { useT } from '../../../i18n/I18n'
import { useRouter } from '../../../router/Router'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog'
import { ConnectionTile } from './ConnectionTile'
import { ConnectionUnread } from './ConnectionUnread'
import { useRead } from '../../../hooks/useRead'
import { Loading } from '../../Loading'

// The dialog's body loads when the dialog opens.
const PlayerConnection = lazy(() => import('./PlayerConnection').then((m) => ({ default: m.PlayerConnection })))

/**
 * The classbeat-player row of Account, Connections (ADR 0034 section 6) and its dialog. The row is
 * left out while the player is switched off and nothing is connected. `/account/player`, where the
 * player's link returns (`?result=`), opens the dialog; closing it goes back to
 * `/account#connections`, so the result is not shown twice.
 */
export function PlayerRow({ held = false }: { held?: boolean }) {
  const t = useT()
  const { path, navigate } = useRouter()
  const fromAddress = path === PLAYER_PATH
  const read = useRead(getPlayerStatus)
  const status = read.data ?? null
  const [open, setOpen] = useState(fromAddress)

  // A link to /account/player while Connections is already shown opens the dialog too.
  const [wasFromAddress, setWasFromAddress] = useState(fromAddress)
  if (fromAddress !== wasFromAddress) {
    setWasFromAddress(fromAddress)
    if (fromAddress) setOpen(true)
  }

  const close = () => {
    setOpen(false)
    if (fromAddress) navigate('/account#connections', { replace: true, scroll: false })
  }
  const notConnected = status?.status === 'not_connected'
  const offered = status !== null && (!notConnected || status.linkEnabled || fromAddress)

  return (
    <>
      {read.data === undefined && read.failure !== null ? (
        <ConnectionUnread name={held || fromAddress ? t('player.name') : null} failure={read.failure} reading={read.reading} onRetry={read.retry} />
      ) : null}
      {offered ? (
        <ConnectionTile
          testId="connection-player"
          mark="P"
          name={t('player.name')}
          optional
          state={notConnected ? 'none' : status.status === 'connected' ? 'connected' : 'again'}
          pill={
            notConnected ? (
              t('conn.notConnected')
            ) : (
              <span data-testid="player-status">
                {status.status === 'connected' ? t('mowl.statusConnected') : t('mowl.statusAgain')}
              </span>
            )
          }
          detail={t('conn.player.purpose')}
          action={
            <Button
              variant="secondary"
              aria-label={notConnected ? t('player.connect') : t('player.manage')}
              onClick={() => {
                setOpen(true)
              }}
            >
              {notConnected ? t('conn.connect') : t('conn.manage')}
            </Button>
          }
        />
      ) : null}
      <Dialog
        open={open && status !== null}
        onOpenChange={(next) => {
          if (!next) close()
        }}
      >
        <DialogContent className="w-[min(36rem,calc(100%-2rem))]">
          <DialogTitle>{t('player.name')}</DialogTitle>
          <DialogDescription>{t('conn.player.purpose')}</DialogDescription>
          {status !== null ? (
            <Suspense fallback={<Loading />}>
              <PlayerConnection status={status} onStatus={read.replace} />
            </Suspense>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
