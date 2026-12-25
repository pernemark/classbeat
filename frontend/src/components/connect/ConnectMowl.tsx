import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { getConnectionsView } from '../../api/connections'
import { useRead } from '../../hooks/useRead'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { ReadFailed } from '../ReadFailed'
import { Button } from '../ui/button'
import { MowlSignIn } from './MowlSignIn'

/**
 * Asks for MOWL where it is needed (ADR 0043 section 6): why, in one sentence, and the button. The sign-in
 * is the account page's own dialog, opened here, so the page under it (the class, its text, its choices)
 * is never left; a sign-in that fails says so in the dialog and can be tried again. Connecting starts
 * nothing: once MOWL is there `done` takes the place of the question (the button that goes on), and
 * the focus goes to it.
 */
export function ConnectMowl({
  why,
  done = null,
  onConnected,
}: {
  why: CatalogueKey
  /** Shown once MOWL is connected: what the user presses to go on. */
  done?: ReactNode
  onConnected?: () => void
}) {
  const t = useT()
  const { data, failure, reading, retry, reload } = useRead(() => getConnectionsView())
  const [open, setOpen] = useState(false)
  const [made, setMade] = useState(false)
  const place = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const mowl = data?.connections.find((c) => c.provider === 'mowl')
  const connected = made || mowl?.status === 'connected'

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

  const onMade = useCallback(() => {
    setOpen(false)
    setMade(true)
    onConnected?.()
  }, [onConnected])

  if (data === undefined && !made) {
    return failure === null ? (
      <p className="m-0 text-muted" role="status" aria-busy="true">
        {t('common.loading')}
      </p>
    ) : (
      <ReadFailed failure={failure} reading={reading} onRetry={retry} />
    )
  }
  return (
    <div
      ref={place}
      tabIndex={-1}
      data-testid="connect-mowl"
      data-connected={connected}
      className="flex flex-col items-start gap-3 rounded-lg border-2 border-solid border-text bg-surface p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
          {t(mowl === undefined ? 'mowl.connectButton' : 'mowl.connectAgainButton')}
        </Button>
      )}
      <MowlSignIn
        open={open}
        qr={data?.mowlQrEnabled === true}
        again={mowl !== undefined}
        back={made ? place : button}
        onClose={() => {
          setOpen(false)
        }}
        onConnected={onMade}
      />
    </div>
  )
}
