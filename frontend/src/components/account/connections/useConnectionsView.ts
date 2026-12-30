import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getConnectionsView,
  type Connection,
  type ConnectionsAnswer,
  type SwedebeatAccess,
} from '../../../api/connections'
import { failureOf, type ReadFailure } from '../../../lib/readState'

export interface ConnectionsView {
  mowl: Connection | null
  swedebeat: Connection | null
  access: SwedebeatAccess
  qrEnabled: boolean
  /** The providers the user has a connection row for: those they are known to be offered. */
  held: string[]
}

const connectionOf = (all: ConnectionsAnswer, provider: string) =>
  all.connections.find((item) => item.provider === provider) ?? null

/** What the connection list shows, read on opening and again after a change. */
export function useConnectionsView() {
  const [view, setView] = useState<ConnectionsView | null>(null)
  const [failure, setFailure] = useState<ReadFailure | null>(null)
  const [reading, setReading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const retry = () => {
    setReading(true)
    setAttempt((n) => n + 1)
  }

  const show = useCallback((all: ConnectionsAnswer) => {
    setView({
      mowl: connectionOf(all, 'mowl'),
      swedebeat: connectionOf(all, 'swedebeat'),
      access: all.swedebeat,
      qrEnabled: all.mowlQrEnabled,
      held: all.connections.map((item) => item.provider),
    })
    setFailure(null)
  }, [])
  // Only the read that was sent last may say what is there: an older, slow one does not know of a change since.
  const newest = useRef(0)
  // After a change: it went through, so a read that brings nothing is shown as stale.
  const load = useCallback(async () => {
    const mine = ++newest.current
    const last = () => mine === newest.current
    await getConnectionsView().then(
      (all) => {
        if (last()) show(all)
      },
      (error: unknown) => {
        if (last()) setFailure(failureOf(error))
      },
    )
  }, [show])
  /** What a change of this page did, before it is read again. */
  const patch = useCallback((change: (was: ConnectionsView) => Partial<ConnectionsView>) => {
    setView((was) => (was === null ? was : { ...was, ...change(was) }))
  }, [])

  useEffect(() => {
    let current = true
    void load().then(() => {
      if (current) setReading(false)
    })
    return () => {
      current = false
    }
  }, [load, attempt])

  return { view, failure, reading, retry, show, load, patch }
}
