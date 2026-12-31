import { useEffect, useState } from 'react'
import {
  disconnectMowl,
  disconnectSwedebeat,
  getConnectionsView,
  setSwedebeatPreference,
  type Connection,
} from '../../../api/connections'
import { useGuard } from '../../../auth/prompts'
import { useCheckedWrite } from '../../../hooks/useCheckedWrite'
import { useLayout } from '../../../hooks/useLayout'
import { isPhoneDevice } from '../../../hooks/usePhoneDevice'
import { useRouter } from '../../../router/Router'
import type { SpotifyStatus } from '../../../api/spotify'
import { useT } from '../../../i18n/I18n'
import { Notice } from '../../forms'
import { Button } from '../../ui/button'
import { forgetWarning } from '../mowlWarning'
import { ConfirmDisconnect } from './ConfirmDisconnect'
import { describeConnection, type Which } from './connectionStatus'
import { ConnectionTile } from './ConnectionTile'
import { MowlDialog } from './MowlDialog'
import { OneStepLeft } from './OneStepLeft'
import { PlayerRow } from './PlayerRow'
import { SPOTIFY_PATH, SpotifyRow } from './SpotifyRow'
import { SwedebeatDialog } from './SwedebeatDialog'
import { ReadFailed } from '../../ReadFailed'
import { WriteUnknown } from '../../WriteUnknown'
import { useConnectionsView } from './useConnectionsView'
import { Loading } from '../../Loading'

type Open = { kind: 'connect' | 'disconnect'; which: Which } | null

/**
 * Account, Connections (ADR 0028 section 3): MOWL, Spotify and Swedebeat as three rows. Each has a
 * status line and one button; Connect opens a dialog for that service, Disconnect asks first.
 * Spotify's dialog is also opened by /account/spotify, where Spotify's callback returns
 * (SpotifyRow). classbeat-player has its own row and dialog (PlayerRow), opened by /account/player.
 * Swedebeat is always listed, as optional.
 */
export function ConnectionsList({ onLinked }: { onLinked?: (count: number) => void }) {
  const t = useT()
  const { navigate } = useRouter()
  const guard = useGuard()
  const layout = useLayout()
  const { view, failure, reading, retry, show, load, patch } = useConnectionsView()
  const off = useCheckedWrite({ read: getConnectionsView, show, sure: true })
  const [leaving, setLeaving] = useState<Which | null>(null)
  const [open, setOpen] = useState<Open>(null)
  const [note, setNote] = useState<string | null>(null)
  // Spotify's row loads its own status; null when song picking is off, undefined while unknown.
  const [spotify, setSpotify] = useState<SpotifyStatus['status'] | null | undefined>(undefined)
  const mowlLinked = view === null ? null : view.mowl?.status === 'connected'
  useEffect(() => {
    if (mowlLinked !== null && spotify !== undefined) onLinked?.((mowlLinked ? 1 : 0) + (spotify === 'connected' ? 1 : 0))
  }, [mowlLinked, spotify, onLinked])

  const close = () => {
    setOpen(null)
  }
  const connected = (which: Which) => (connection: Connection) => {
    patch((was) => ({
      [which]: connection,
      ...(which === 'swedebeat' ? { access: { ...was.access, usesSwedebeat: true } } : {}),
    }))
    setNote(t(which === 'mowl' ? 'mowl.connected' : 'swed.connected'))
    // A connect that was answered late closes its own dialog, never one that was opened since.
    setOpen((was) => (was?.kind === 'connect' && was.which === which ? null : was))
  }
  const disconnect = (which: Which) => {
    close()
    setNote(null)
    setLeaving(which)
    const task = which === 'mowl' ? disconnectMowl : disconnectSwedebeat
    const text = which === 'mowl' ? 'mowl.disconnect' : 'swed.disconnect'
    void off.send((listener) => guard({ text, destructive: true }, task, listener), {
      about: which,
      went: (seen) => !seen.connections.some((item) => item.provider === which),
      done: async () => {
        patch(() => ({ [which]: null }))
        setNote(t(which === 'mowl' ? 'mowl.disconnected' : 'swed.disconnected'))
        if (which === 'swedebeat') await setSwedebeatPreference(false).catch(() => undefined)
        await load()
      },
    })
  }

  if (view === null && failure !== null)
    // Spotify's row loads its own status and owns its dialog, so a link to /account/spotify (the
    // return from Spotify) still opens it when the list could not be loaded.
    return (
      <section aria-labelledby="connections-title" className="flex flex-col gap-3">
        <h2 id="connections-title" className="m-0 font-display text-2xl font-extrabold">
          {t('conn.title')}
        </h2>
        <ReadFailed failure={failure} reading={reading} onRetry={retry} message={t('mowl.loadFailed')} />
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(18rem,100%),1fr))] gap-4 p-0 empty:hidden">
          <SpotifyRow />
          <PlayerRow />
        </ul>
      </section>
    )
  if (view === null) return <Loading />

  const { mowl, swedebeat, access, held } = view
  const words = {
    connected: t('mowl.statusConnected'),
    again: t('mowl.statusAgain'),
    none: t('conn.notConnected'),
  }
  const askDisconnect = (which: Which, label: string) => (
    <Button
      variant="secondary"
      aria-label={label}
      disabled={off.busy}
      onClick={() => {
        setOpen({ kind: 'disconnect', which })
      }}
    >
      {t('conn.disconnect')}
    </Button>
  )
  const askConnect = (which: Which, label: string, text: string) => (
    <Button
      variant="secondary"
      aria-label={label}
      disabled={off.busy && leaving === which} // a disconnect that arrives late would take it away again
      onClick={() => {
        setOpen({ kind: 'connect', which })
      }}
    >
      {text}
    </Button>
  )
  const mowlOn = mowl?.status === 'connected'
  // The first required connection still missing (MOWL, then Spotify when it is offered).
  const step = !mowlOn
    ? {
        missing: t('conn.mowl.name'),
        linked: spotify === 'connected' ? 1 : 0,
        onConnect: () => {
          setOpen({ kind: 'connect', which: 'mowl' })
        },
      }
    : spotify !== null && spotify !== undefined && spotify !== 'connected'
      ? {
          missing: t('spot.title'),
          linked: 1,
          onConnect: () => {
            navigate(SPOTIFY_PATH)
          },
        }
      : null
  const sbOn = swedebeat?.status === 'connected'
  // The flag is on and the server holds Swedebeat's app key (ADR 0015); otherwise the row says so.
  const canConnectSwedebeat = access.enabled && access.available

  return (
    <section aria-labelledby="connections-title" className="flex flex-col gap-3">
      {step !== null ? <OneStepLeft {...step} /> : null}
      <h2 id="connections-title" className="m-0 font-display text-2xl font-extrabold">
        {t('conn.title')}
      </h2>
      <WriteUnknown write={off}>{note ? <Notice kind="success">{note}</Notice> : null}</WriteUnknown>
      {off.error ? <Notice kind="error">{off.error}</Notice> : null}
      {failure !== null ? <ReadFailed failure={failure} reading={reading} onRetry={retry} stale /> : null}
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(18rem,100%),1fr))] gap-4 p-0">
        <ConnectionTile
          testId="connection-mowl"
          mark="M"
          name={t('conn.mowl.name')}
          optional={false}
          {...describeConnection(mowl, t('conn.mowl.purpose'), words)}
          action={
            mowlOn
              ? askDisconnect('mowl', t('mowl.disconnect'))
              : askConnect('mowl', mowl ? t('mowl.connectAgainButton') : t('mowl.connectButton'), t('conn.connect'))
          }
        />
        <SpotifyRow onStatus={setSpotify} held={held.includes('spotify')} />
        <PlayerRow held={held.includes('player')} />
        <ConnectionTile
          testId="connection-swedebeat"
          mark="Sb"
          name={t('swed.title')}
          optional
          {...describeConnection(
            swedebeat,
            !canConnectSwedebeat && swedebeat === null ? t('conn.swedebeat.unavailable') : t('conn.swedebeat.purpose'),
            words,
          )}
          action={
            sbOn
              ? askDisconnect('swedebeat', t('swed.disconnect'))
              : canConnectSwedebeat
                ? askConnect('swedebeat', swedebeat ? t('swed.connectAgain') : t('swed.connect'), t('conn.connect'))
                : null
          }
        />
      </ul>

      <MowlDialog
        open={open?.kind === 'connect' && open.which === 'mowl'}
        qr={view.qrEnabled && layout !== 'phone' && !isPhoneDevice()}
        before={mowl}
        onSeen={show}
        onClose={close}
        onConnected={connected('mowl')}
      />
      <SwedebeatDialog
        open={open?.kind === 'connect' && open.which === 'swedebeat'}
        wasUsing={access.usesSwedebeat}
        before={swedebeat}
        onSeen={show}
        onClose={close}
        onConnected={connected('swedebeat')}
      />
      <ConfirmDisconnect
        open={open?.kind === 'disconnect' && open.which === 'mowl'}
        title={t('conn.disconnectMowl')}
        text={forgetWarning()}
        yes={t('mowl.yesDisconnect')}
        busy={off.busy}
        onYes={() => {
          disconnect('mowl')
        }}
        onClose={close}
      />
      <ConfirmDisconnect
        open={open?.kind === 'disconnect' && open.which === 'swedebeat'}
        title={t('conn.disconnectSwedebeat')}
        text={t('swed.confirmText')}
        yes={t('swed.disconnectYes')}
        busy={off.busy}
        onYes={() => {
          disconnect('swedebeat')
        }}
        onClose={close}
      />
    </section>
  )
}
