import { Suspense, lazy, useEffect, useState, type RefObject } from 'react'
import type { Connection } from '../../api/connections'
import { useLayout } from '../../hooks/useLayout'
import { isPhoneDevice } from '../../hooks/usePhoneDevice'
import { focusIsFree } from '../../lib/focusIsFree'

const MowlDialog = lazy(() => import('../account/connections/MowlDialog').then((m) => ({ default: m.MowlDialog })))

/**
 * The account page's MOWL dialog, opened where MOWL is needed (ADR 0043 section 6): the page under it is
 * never left. It is loaded when it is first opened and then stays, so that closing it is the dialog's own.
 * It has no trigger of its own and the page is inert until it has closed, so the focus is put back here.
 */
export function MowlSignIn({
  open,
  qr,
  again,
  note,
  back,
  onClose,
  onConnected,
}: {
  open: boolean
  /** The server offers the QR code (it is still left out on a phone). */
  qr: boolean
  again: boolean
  /** One line in the dialog: what waits meanwhile. */
  note?: string
  /** Where the focus goes when it closes. */
  back: RefObject<HTMLElement | null>
  onClose: () => void
  onConnected: (connection: Connection) => void
}) {
  const layout = useLayout()
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  useEffect(() => {
    if (open || !opened) return
    const later = setTimeout(() => {
      if (focusIsFree()) back.current?.focus()
    })
    return () => {
      clearTimeout(later)
    }
  }, [open, opened, back])
  if (!opened) return null
  return (
    <Suspense fallback={null}>
      <MowlDialog open={open} qr={qr && layout !== 'phone' && !isPhoneDevice()} again={again} note={note} onClose={onClose} onConnected={onConnected} />
    </Suspense>
  )
}
