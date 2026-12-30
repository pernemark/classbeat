import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { getConnectionsView, type Connection, type ConnectionsAnswer } from '../../api/connections'
import { useFocusParentOnLeave } from '../../hooks/useFocusParentOnLeave'
import { useRead } from '../../hooks/useRead'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { ReadFailed } from '../ReadFailed'
import { Button } from '../ui/button'
import { MowlSignIn } from './MowlSignIn'

interface Props {
  why: CatalogueKey
  /** Shown once MOWL is connected: what the user presses to go on. */
  done?: ReactNode
  onConnected?: () => void
}

/**
 * Asks for MOWL where it is needed (ADR 0043 section 6): why, in one sentence, and the button. The sign-in
 * is the account page's own dialog, opened here, so the page under it (the class, its text, its choices)
 * is never left; a sign-in that fails says so in the dialog and can be tried again. Connecting starts
 * nothing: once MOWL is there `done` takes the place of the question (the button that goes on), and
 * the focus goes to it.
 */
export function ConnectMowl(props: Props) {
  const t = useT()
  const { data, failure, reading, retry, reload, replace } = useRead(() => getConnectionsView())
  // Connected in another tab, or on the account page: seen on coming back.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== 'hidden') void reload()
    }
    window.addEventListener('focus', again)
    return () => {
      window.removeEventListener('focus', again)
    }
  }, [reload])
  if (data === undefined) {
    return failure === null ? (
      <p className="m-0 text-muted" role="status" aria-busy="true">
        {t('common.loading')}
      </p>
    ) : (
      <ReadFailed failure={failure} reading={reading} onRetry={retry} />
    )
  }
  return <Asked {...props} mowl={data.connections.find((c) => c.provider === 'mowl') ?? null} qr={data.mowlQrEnabled} onSeen={replace} />
}

function Asked({ why, done = null, onConnected, mowl, qr, onSeen }: Props & { mowl: Connection | null; qr: boolean; onSeen: (seen: ConnectionsAnswer) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [made, setMade] = useState(false)
  const place = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useFocusParentOnLeave(place) // what it asked for may take its place
  const connected = made || mowl?.status === 'connected'
  const onMade = useCallback(() => {
    setOpen(false)
    setMade(true)
  }, [])
  const tell = useRef(onConnected)
  useEffect(() => {
    tell.current = onConnected
  })
  // Told once the dialog has given the focus back (`MowlSignIn`): what it leads to may take this place away.
  useEffect(() => {
    if (!made) return
    const later = setTimeout(() => {
      tell.current?.()
    })
    return () => {
      clearTimeout(later)
    }
  }, [made])

  return (
    <div
      ref={place}
      tabIndex={-1}
      data-testid="connect-mowl"
      data-connected={connected}
      data-screen-only=""
      className="flex flex-col items-start gap-3 rounded-lg border-2 border-solid border-text bg-surface p-4 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <p className="m-0 text-[0.9375rem]" role="status">
        {t(connected ? 'mowl.connected' : why)}
      </p>
      {connected ? (
        done
      ) : (
        <Button
          ref={button}
          onClick={() => {
            setOpen(true)
          }}
        >
          {t(mowl === null ? 'mowl.connectButton' : 'mowl.connectAgainButton')}
        </Button>
      )}
      <MowlSignIn
        open={open}
        qr={qr}
        before={mowl}
        onSeen={onSeen}
        back={made ? place : button}
        onClose={() => {
          setOpen(false)
        }}
        onConnected={onMade}
      />
    </div>
  )
}
