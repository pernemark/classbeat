import type { Connection, ConnectionsAnswer } from '../../../api/connections'
import type { Which } from './connectionStatus'

/** The connection a connect made: there, usable, and not the one from before (each connect sets the time again). */
export function madeSince(before: Connection | null, which: Which, seen: ConnectionsAnswer): Connection | null {
  const now = seen.connections.find((item) => item.provider === which)
  if (now?.status !== 'connected') return null
  return before?.status === 'connected' && before.connectedAt === now.connectedAt ? null : now
}
