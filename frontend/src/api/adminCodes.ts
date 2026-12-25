import { ApiError, get } from './client'
import { adminWrite, BASE, nextOffset, PAGE_SIZE } from './admin'
import { readAnswer, type Listener } from './deadline'
import { count, isObject, list, object, optionalText, strings, text, type JsonObject } from './decode'

// The admin area's Codes (backend/src/classbeat/admin/codes.py, #220). A created invite or redeem code
// is returned to the caller once and never kept here; only the create answer ever carries it.

export interface Person {
  id: string
  /** null when the account is gone. */
  email: string | null
}

export interface Invite {
  id: string
  createdBy: Person | null
  usedBy: Person | null
  createdAt: string
  expiresAt: string
  usedAt: string | null
  state: string
}

export interface RedeemCode {
  id: string
  label: string
  planId: string | null
  features: string[]
  grantDays: number
  maxRedemptions: number
  redeemedCount: number
  expiresAt: string
  disabledAt: string | null
  createdBy: Person | null
  createdAt: string
  state: string
}

/** A create response: the code is shown once by the caller and then dropped. */
export interface Created<T> {
  code: string
  item: T
}

function decodePerson(value: unknown): Person | null {
  if (value === null || value === undefined) return null
  const item = object(value, 'person')
  return { id: text(item, 'id'), email: optionalText(item, 'email') }
}

function decodeInvite(value: unknown): Invite {
  const item = object(value, 'invite')
  return {
    id: text(item, 'id'),
    createdBy: decodePerson(item.created_by),
    usedBy: decodePerson(item.used_by),
    createdAt: text(item, 'created_at'),
    expiresAt: text(item, 'expires_at'),
    usedAt: optionalText(item, 'used_at'),
    state: text(item, 'state'),
  }
}

function decodeCode(value: unknown): RedeemCode {
  const item = object(value, 'redeem code')
  return {
    id: text(item, 'id'),
    label: text(item, 'label'),
    planId: optionalText(item, 'plan_id'),
    features: strings(item, 'features'),
    grantDays: count(item, 'grant_days'),
    maxRedemptions: count(item, 'max_redemptions'),
    redeemedCount: count(item, 'redeemed_count'),
    expiresAt: text(item, 'expires_at'),
    disabledAt: optionalText(item, 'disabled_at'),
    createdBy: decodePerson(item.created_by),
    createdAt: text(item, 'created_at'),
    state: text(item, 'state'),
  }
}

function created<T>(value: unknown, key: string, decode: (item: unknown) => T): Created<T> {
  const body = object(value, 'created')
  const code = body.code
  if (typeof code !== 'string' || code === '' || !isObject(body[key])) throw new ApiError(500, 'bad_response', null, undefined)
  return { code, item: decode(body[key]) }
}

export function invitesPath(offset: number): string {
  return `${BASE}/invites?offset=${String(offset)}&limit=${String(PAGE_SIZE)}`
}

export function codesPath(offset: number): string {
  return `${BASE}/redeem-codes?offset=${String(offset)}&limit=${String(PAGE_SIZE)}`
}

export async function listInvites(
  offset: number,
  signal?: AbortSignal,
): Promise<{ invites: Invite[]; nextOffset: number | null }> {
  const body = object(await get(invitesPath(offset), signal), 'invites')
  return { invites: list(body, 'invites').map(decodeInvite), nextOffset: nextOffset(body) }
}

export async function createInvite(expiresDays: number, listener: Listener): Promise<Created<Invite>> {
  const answer = await adminWrite('POST', `${BASE}/invites`, listener, { expires_days: expiresDays })
  return readAnswer(answer, (body) => created(body, 'invite', decodeInvite))
}

export async function disableInvite(id: string, listener: Listener): Promise<void> {
  await adminWrite('POST', `${BASE}/invites/${encodeURIComponent(id)}/disable`, listener)
}

export async function listCodes(
  offset: number,
  signal?: AbortSignal,
): Promise<{ codes: RedeemCode[]; nextOffset: number | null }> {
  const body = object(await get(codesPath(offset), signal), 'redeem codes')
  return { codes: list(body, 'redeem_codes').map(decodeCode), nextOffset: nextOffset(body) }
}

export interface CodeInput {
  label: string
  planId: string | null
  features: string[]
  grantDays: number
  maxRedemptions: number
  expiresAt: string
}

export async function createCode(input: CodeInput, listener: Listener): Promise<Created<RedeemCode>> {
  const body: JsonObject = {
    label: input.label,
    features: input.features,
    grant_days: input.grantDays,
    max_redemptions: input.maxRedemptions,
    expires_at: input.expiresAt,
  }
  if (input.planId !== null) body.plan_id = input.planId
  const answer = await adminWrite('POST', `${BASE}/redeem-codes`, listener, body)
  return readAnswer(answer, (made) => created(made, 'redeem_code', decodeCode))
}

export async function disableCode(id: string, listener: Listener): Promise<void> {
  await adminWrite('POST', `${BASE}/redeem-codes/${encodeURIComponent(id)}/disable`, listener)
}
