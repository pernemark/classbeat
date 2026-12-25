import { ApiError, get, listening } from './client'
import type { Listener } from './deadline'
import {
  count,
  flag,
  list,
  object,
  optionalText,
  strings,
  text,
  type JsonObject,
} from './decode'
import { errorMessage } from './messages'
import { usd } from '../i18n/format'

// The admin area's API (ADR 0011 section 6): Users (backend/src/classbeat/admin/users.py, #218),
// read here; their writes are `adminUserWrites.ts`, the Codes `adminCodes.ts`. Every route is behind
// the admin gate; writes need a step-up (403 `stepup_required`). Server text is data, rendered as text only.

export const BASE = '/api/admin'

/**
 * An admin write: waited for however long it takes (#1650). The gate answers 503 `admin_unavailable`
 * (`admin/routes.py`) and the limiter 503 `busy` before the route acts; any other 5xx says nothing.
 */
export function adminWrite(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  listener: Listener,
  body: unknown = method === 'DELETE' ? undefined : {},
  refusals: readonly string[] = [],
): Promise<unknown> {
  return listening(method, path, listener, { body, refusals: ['admin_unavailable', ...refusals] })
}

// --- users -------------------------------------------------------------------------------------

export interface PlanSummary {
  id: string
  name: string
  source: string | null
  endsAt: string | null
}

export interface AdminUser {
  id: string
  email: string
  createdAt: string
  role: string
  disabledAt: string | null
  plan: PlanSummary
  features: string[]
  classesHeld: number
  classesLimit: number
  costMicros: number
}

export interface UserPage {
  users: AdminUser[]
  nextOffset: number | null
}

export interface Entitlement {
  id: string
  planId: string | null
  features: string[]
  source: string
  startsAt: string
  endsAt: string | null
  note: string | null
  revokedAt: string | null
  createdAt: string
  active: boolean
}

export interface LedgerRow {
  id: string
  period: string
  planId: string
  state: string
  reason: string | null
  settledAt: string | null
  createdAt: string
}

export interface ConnectionStatus {
  provider: string
  status: string
  lastError: string | null
  connectedAt: string | null
  lastUsedAt: string | null
}

export interface UserDetail extends AdminUser {
  entitlements: Entitlement[]
  ledger: LedgerRow[]
  connections: ConnectionStatus[]
}

export function nextOffset(body: JsonObject): number | null {
  const value = body.next_offset
  return typeof value === 'number' ? value : null
}

function decodeUser(value: unknown): AdminUser {
  const item = object(value, 'user')
  const plan = object(item.plan, 'plan')
  return {
    id: text(item, 'id'),
    email: text(item, 'email'),
    createdAt: text(item, 'created_at'),
    role: text(item, 'role'),
    disabledAt: optionalText(item, 'disabled_at'),
    plan: {
      id: text(plan, 'id'),
      name: text(plan, 'name'),
      source: optionalText(plan, 'source'),
      endsAt: optionalText(plan, 'ends_at'),
    },
    features: strings(item, 'features'),
    classesHeld: count(item, 'classes_held'),
    classesLimit: count(item, 'classes_limit'),
    costMicros: count(item, 'cost_micros'),
  }
}

export function decodeEntitlement(value: unknown): Entitlement {
  const item = object(value, 'entitlement')
  return {
    id: text(item, 'id'),
    planId: optionalText(item, 'plan_id'),
    features: strings(item, 'features'),
    source: text(item, 'source'),
    startsAt: text(item, 'starts_at'),
    endsAt: optionalText(item, 'ends_at'),
    note: optionalText(item, 'note'),
    revokedAt: optionalText(item, 'revoked_at'),
    createdAt: text(item, 'created_at'),
    active: flag(item, 'active'),
  }
}

function decodeDetail(value: unknown): UserDetail {
  const item = object(value, 'user')
  return {
    ...decodeUser(item),
    entitlements: list(item, 'entitlements').map(decodeEntitlement),
    ledger: list(item, 'ledger').map((row) => {
      const entry = object(row, 'ledger')
      return {
        id: text(entry, 'id'),
        period: text(entry, 'period'),
        planId: text(entry, 'plan_id'),
        state: text(entry, 'state'),
        reason: optionalText(entry, 'reason'),
        settledAt: optionalText(entry, 'settled_at'),
        createdAt: text(entry, 'created_at'),
      }
    }),
    connections: list(item, 'connections').map((row) => {
      const entry = object(row, 'connection')
      return {
        provider: text(entry, 'provider'),
        status: text(entry, 'status'),
        lastError: optionalText(entry, 'last_error'),
        connectedAt: optionalText(entry, 'connected_at'),
        lastUsedAt: optionalText(entry, 'last_used_at'),
      }
    }),
  }
}

export const PAGE_SIZE = 50

/** The users list path: an email prefix (only in this API request, never the page's address). */
export function usersPath(prefix: string, offset: number): string {
  const params = new URLSearchParams()
  if (prefix.trim() !== '') params.set('q', prefix.trim())
  params.set('offset', String(offset))
  params.set('limit', String(PAGE_SIZE))
  return `${BASE}/users?${params.toString()}`
}

export async function listUsers(prefix: string, offset: number, signal?: AbortSignal): Promise<UserPage> {
  const body = object(await get(usersPath(prefix, offset), signal), 'users')
  return { users: list(body, 'users').map(decodeUser), nextOffset: nextOffset(body) }
}

export function userPath(id: string): string {
  return `${BASE}/users/${encodeURIComponent(id)}`
}

export async function getUser(id: string, signal?: AbortSignal): Promise<UserDetail> {
  return decodeDetail(await get(userPath(id), signal))
}

// --- wording -----------------------------------------------------------------------------------

const ADMIN_REASONS: Record<string, string> = {
  forbidden: 'Your account is not an admin account.',
  not_found: 'That no longer exists.',
  // Admin pages are English-only and reload themselves, so this is not the shared catalogue's
  // "Reload the list." text (`error.reason.already_decided`).
  already_decided: 'That request was decided already. The list shows the current queue.',
  target_is_admin: 'Admins cannot be disabled or deleted here. Use the command line.',
  email_mismatch: 'The email you typed does not match this account.',
  already_revoked: 'That entitlement was already revoked.',
  unknown_plan: 'There is no such plan.',
  ends_in_past: 'The end date must be in the future.',
  expires_in_past: 'The expiry must be in the future.',
  invite_used: 'That invite has been used already.',
  already_expired: 'That invite has expired already.',
  already_disabled: 'That code is disabled already.',
  admin_unavailable: 'The admin area is not available right now.',
  stepup_required: 'This change needs a two-factor code.',
  mfa_required: 'Confirm your two-factor code to continue.',
  invalid_code: 'That code is not right. Try again.',
  // Usage, jobs and the audit log (#226).
  bad_month: 'Pick a month to show.',
  period_invalid: 'The start of the period must be before its end.',
  filter_invalid: 'That filter is too long. Shorten it and try again.',
  // Refunds (#221) and Settings (#222).
  already_refunded: 'That credit was refunded already.',
  not_committed: 'Only a used credit can be refunded. A running class still holds its credit, and a released one was given back already.',
  environment_only: 'Open sign-up can only be set on the server.',
  invalid_value: 'That value is not allowed here.',
  above_environment_bound: 'That is more than the server allows.',
  plan_above_instructor: 'A trial cannot be of a plan above Instructor.',
  unknown_key: 'There is no such setting.',
  out_of_range: 'That number or date is outside the allowed range.',
  price_incomplete:
    'An introduction price needs its end date (and the date needs the price), and any price needs a currency.',
  nothing_to_change: 'Nothing was changed.',
  // Mail (#653).
  essential_kind: 'That mail is always sent and cannot be switched off.',
  unknown_kind: 'There is no such mail.',
  mail_not_configured: 'The server has no mail server set up, so nothing can be sent.',
  send_failed: 'The mail server did not accept the message. Try again later.',
}

/** The text for an admin API error. */
export function adminError(error: unknown): string {
  if (error instanceof ApiError && error.reason !== null && Object.hasOwn(ADMIN_REASONS, error.reason)) {
    return ADMIN_REASONS[error.reason] ?? errorMessage(error)
  }
  return errorMessage(error)
}

/** Micro-dollars as dollars and cents (the admin sees costs; users never do). */
export function dollars(micros: number): string {
  return usd(micros / 1_000_000)
}
