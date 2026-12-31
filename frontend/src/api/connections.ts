import { ApiError, get, listening, postGivingUp, request } from './client'
import { ANSWER_TIMEOUT_MS, PROVIDER_READ_TIMEOUT_MS, readAnswer, type Listener, type Still } from './deadline'
import { DecodeError, flag, list, object, optionalText, text } from './decode'

// Provider connections (ADR 0004, backend/src/classbeat/connections/routes.py). Statuses and
// error categories come from the backend; nothing secret is ever part of these answers.

export interface Connection {
  /** The user's own connection id: what a job input names. */
  id: string
  provider: string
  /** `connected` or `needs_reconnect`. */
  status: string
  /** An ADR 0004 section 5 category, never a provider message. */
  lastError: string | null
  connectedAt: string
  lastUsedAt: string | null
  /** The provider account's email, where the page shows it (Swedebeat only). */
  account: string | null
}

/**
 * Whether the Swedebeat card may show its form (ADR 0015): the flag is on and the server holds the app key.
 * `usesSwedebeat` is the user's own "I use Swedebeat" preference (#525, default off): Swedebeat shows for a
 * user only when `enabled` and `usesSwedebeat` are both true.
 */
export interface SwedebeatAccess {
  enabled: boolean
  available: boolean
  usesSwedebeat: boolean
}

function decodeConnection(value: unknown): Connection {
  const item = object(value, 'connection')
  return {
    id: text(item, 'id'),
    provider: text(item, 'provider'),
    status: text(item, 'status'),
    lastError: optionalText(item, 'last_error'),
    connectedAt: text(item, 'connected_at'),
    lastUsedAt: optionalText(item, 'last_used_at'),
    account: optionalText(item, 'account'),
  }
}

export async function getConnections(): Promise<Connection[]> {
  const body = object(await get('/api/connections'), 'connections')
  return list(body, 'connections').map(decodeConnection)
}

/** What a connect answers with a 5xx when the sign-in was not stored (`failure_response`, connections/routes.py). */
const NOT_STORED = ['upstream_unavailable', 'key_unavailable', 'unknown'] as const

/** The connection a job is started with, or the server's own refusal when there is none that works. */
export async function connectedId(provider: string): Promise<string> {
  const connection = (await getConnections()).find((c) => c.provider === provider)
  if (connection === undefined || connection.status !== 'connected') throw new ApiError(409, 'not_connected', null, undefined)
  return connection.id
}

/** Sends the MOWL email and password once, in the JSON body (never the URL). */
export async function connectMowl(email: string, password: string, listener: Listener): Promise<Connection> {
  const body = { email, password }
  const answer = await listening('POST', '/api/connections/mowl', listener, { body, refusals: NOT_STORED })
  return readAnswer(answer, decodeConnection)
}

export async function disconnectMowl(listener: Listener): Promise<void> {
  await listening('DELETE', '/api/connections/mowl', listener)
}

// Connect MOWL by scanning a QR code with the MOWL phone app (ADR 0024). The ticket id is
// classbeat's own random id; MOWL's ticket, topic key and broker password never reach the page.

export interface MowlQrTicket {
  ticketId: string
  /** The QR image's path on our own origin. */
  image: string
  expiresAt: string
}

export type MowlQrState = 'waiting' | 'connected' | 'expired' | 'failed' | 'cancelled'

export interface MowlQrStatus {
  status: MowlQrState
  /** An ADR 0004 section 5 category when the wait failed. */
  reason: string | null
  expiresAt: string
  connection: Connection | null
}

const QR = '/api/connections/mowl/qr'
const QR_STATES: readonly MowlQrState[] = ['waiting', 'connected', 'expired', 'failed', 'cancelled']

/**
 * A new code. Its image must be our own QR route for that ticket: nothing else is ever shown. The server
 * asks MOWL for it. One that never arrives is no use to anybody, and ends by itself (`mowl_qr.py`).
 */
export async function startMowlQr(still?: Still): Promise<MowlQrTicket> {
  const body = object(await postGivingUp(QR, {}, undefined, PROVIDER_READ_TIMEOUT_MS, still), 'qr ticket')
  const ticketId = text(body, 'ticket_id')
  const image = text(body, 'image')
  if (!/^[A-Za-z0-9_-]+$/.test(ticketId) || image !== `${QR}/${ticketId}/image`) {
    throw new DecodeError('qr ticket')
  }
  return { ticketId, image, expiresAt: text(body, 'expires_at') }
}

export async function mowlQrStatus(ticketId: string): Promise<MowlQrStatus> {
  const body = object(await get(`${QR}/${encodeURIComponent(ticketId)}`), 'qr status')
  const status = text(body, 'status')
  const known = QR_STATES.find((state) => state === status)
  return {
    status: known ?? 'failed',
    reason: known === undefined ? 'unknown' : optionalText(body, 'reason'),
    expiresAt: text(body, 'expires_at'),
    connection: body.connection === null || body.connection === undefined ? null : decodeConnection(body.connection),
  }
}

export async function cancelMowlQr(ticketId: string): Promise<void> {
  await request('DELETE', `${QR}/${encodeURIComponent(ticketId)}`, { timeoutMs: ANSWER_TIMEOUT_MS })
}

export interface ConnectionsAnswer {
  connections: Connection[]
  swedebeat: SwedebeatAccess
  /** Whether the page may offer "Scan with the MOWL app" (ADR 0024); an answer without it means off. */
  mowlQrEnabled: boolean
  /** The effective `composer_flow` flag (ADR 0038 section 2); an answer without it means off. */
  composerFlow: boolean
  /** The operator has the composer on, whatever the user's plan covers (#1683); an answer without it means off. */
  composerOn: boolean
  /** The user may write and sketch a class with no MOWL connection (ADR 0043 section 6); an answer without it means no. */
  sketchWithoutMowl: boolean
}

/** The connections and the Swedebeat access block; an answer without the block means off. */
export async function getConnectionsView(): Promise<ConnectionsAnswer> {
  const body = object(await get('/api/connections'), 'connections')
  const access = body.swedebeat === undefined ? null : object(body.swedebeat, 'swedebeat')
  return {
    connections: list(body, 'connections').map(decodeConnection),
    mowlQrEnabled: body.mowl_qr_enabled === true,
    composerFlow: body.composer_flow === true,
    composerOn: body.composer_on === true,
    sketchWithoutMowl: body.sketch_without_mowl === true,
    swedebeat:
      access === null
        ? { enabled: false, available: false, usesSwedebeat: false }
        : {
            enabled: flag(access, 'enabled'),
            available: flag(access, 'available'),
            usesSwedebeat: access.uses_swedebeat === true,
          },
  }
}

/**
 * Sends the Swedebeat email and password once, in the JSON body (never the URL). `force` is true
 * only after the user confirmed that another device (the Swedebeat app) may be signed out.
 */
export async function connectSwedebeat(
  email: string,
  password: string,
  force: boolean,
  listener: Listener,
): Promise<Connection> {
  const body = { email, password, force }
  const refusals = [...NOT_STORED, 'app_key_unavailable']
  const answer = await listening('POST', '/api/connections/swedebeat', listener, { body, refusals })
  return readAnswer(answer, decodeConnection)
}

export async function disconnectSwedebeat(listener: Listener): Promise<void> {
  await listening('DELETE', '/api/connections/swedebeat', listener)
}

/**
 * Stores the user's "I use Swedebeat" preference (#525); returns what the server stored. It only says
 * whether Swedebeat is offered, and storing it twice is the same: given up at the deadline.
 */
export async function setSwedebeatPreference(usesSwedebeat: boolean): Promise<boolean> {
  const body = object(
    await request('PUT', '/api/connections/swedebeat/preference', {
      body: { uses_swedebeat: usesSwedebeat },
      timeoutMs: ANSWER_TIMEOUT_MS,
    }),
    'preference',
  )
  return flag(body, 'uses_swedebeat')
}
