import { get, listening } from './client'
import type { Listener } from './deadline'
import { flag, object, optionalText, text } from './decode'

export interface DeviceSession {
  id: string
  createdAt: string
  lastSeenAt: string
  userAgent: string | null
  /** Seen from a new network or browser since then (ADR 0003 amendment of 2026-11-05, #632). */
  locationChangedAt: string | null
  current: boolean
}

/** `GET /api/auth/sessions`: the user's own signed-in devices. The IP address is not kept here. */
export async function listDevices(signal?: AbortSignal): Promise<DeviceSession[]> {
  const body = await get('/api/auth/sessions', signal)
  if (!Array.isArray(body)) throw new Error('Unexpected response from the server (sessions).')
  return body.map((item: unknown) => {
    const row = object(item, 'session')
    return {
      id: text(row, 'id'),
      createdAt: text(row, 'created_at'),
      lastSeenAt: text(row, 'last_seen_at'),
      userAgent: optionalText(row, 'user_agent'),
      locationChangedAt: optionalText(row, 'location_changed_at'),
      current: flag(row, 'current'),
    }
  })
}

/**
 * Signs out one of the user's own devices (`DELETE /api/auth/sessions/{id}`), never this one: its answer
 * would clear the session cookie, however late it comes (`sessionWrites.ts`).
 */
export async function signOutDevice(id: string, listener: Listener): Promise<void> {
  await listening('DELETE', `/api/auth/sessions/${encodeURIComponent(id)}`, listener)
}
