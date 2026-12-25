import { request } from './client'
import { count, flag, object, strings, text } from './decode'
import { ANSWER_TIMEOUT_MS, readAnswer, type Listener, type Still } from './deadline'
import { sessionWrite } from './sessionWrites'

// Two-factor and "confirm it is you" (ADR 0003 sections 5 to 7; backend/src/classbeat/auth/mfa_routes.py
// and /reauth in signin_routes.py). What may be done when an answer does not come differs per call
// (#1608); backend/tests/test_auth_mfa_lost_answers.py pins what the server says afterwards.

// --- Given up at the deadline: these store nothing and leave the session as it is. ---------------

function giveUpLate(method: 'GET' | 'POST', path: string, signal?: AbortSignal, still?: Still): Promise<unknown> {
  return request(method, path, { body: method === 'POST' ? {} : undefined, signal, timeoutMs: ANSWER_TIMEOUT_MS, still })
}

export interface MfaStatus {
  totpEnabled: boolean
  recoveryCodesLeft: number
}

export async function getMfaStatus(signal?: AbortSignal): Promise<MfaStatus> {
  const body = object(await giveUpLate('GET', '/api/auth/mfa', signal), 'mfa')
  return {
    totpEnabled: flag(body, 'totp_enabled'),
    recoveryCodesLeft: count(body, 'recovery_codes_left'),
  }
}

export async function adminWhoami(signal?: AbortSignal): Promise<string> {
  return text(object(await giveUpLate('GET', '/api/admin/whoami', signal), 'whoami'), 'email')
}

export interface Enrollment {
  secret: string
  qrSvg: string
  pending: string
}

export async function startTotp(still?: Still): Promise<Enrollment> {
  const body = object(await giveUpLate('POST', '/api/auth/mfa/totp/start', undefined, still), 'enrollment')
  return {
    secret: text(body, 'secret'),
    qrSvg: text(body, 'qr_svg'),
    pending: text(body, 'pending'),
  }
}

// --- Never given up: these change the account or replace the session (the old cookie is dead at
// once), so a lost answer is an unknown outcome and a late one is used, unless the user has signed in or
// out since (`sessionWrites.ts`). ------------------------------------------------------------------

function listenOn(path: string, listener: Listener, body: unknown, signal: AbortSignal): Promise<unknown> {
  return request('POST', path, { body, listener, signal })
}

/** The same for a route whose 503 `busy` always comes before it acts: that one is an ordinary refusal. */
function listenOnBusyFirst(
  method: 'POST' | 'DELETE',
  path: string,
  listener: Listener,
  body?: unknown,
  signal?: AbortSignal,
) {
  return request(method, path, { body, listener, refusals: ['busy'], signal })
}

/** The codes exist only in this answer: one that cannot be read is a lost one. */
function recoveryCodes(body: unknown): string[] {
  return readAnswer(body, (answer) => strings(object(answer, 'recovery codes'), 'recovery_codes'))
}

export async function confirmTotp(pending: string, code: string, listener: Listener): Promise<string[]> {
  return recoveryCodes(
    await sessionWrite('rotate', (signal) => listenOn('/api/auth/mfa/totp/confirm', listener, { pending, code }, signal)),
  )
}

export async function removeTotp(listener: Listener): Promise<void> {
  await listenOnBusyFirst('DELETE', '/api/auth/mfa/totp', listener)
}

export async function regenerateRecoveryCodes(listener: Listener): Promise<string[]> {
  return recoveryCodes(await listenOnBusyFirst('POST', '/api/auth/mfa/recovery-codes', listener, {}))
}

/** The second step after sign-in: a TOTP or recovery code. */
export async function verifyMfa(code: string, listener: Listener): Promise<void> {
  await sessionWrite('rotate', (signal) => listenOn('/api/auth/mfa/verify', listener, { code }, signal))
}

/** A TOTP or recovery code, good for five minutes. */
export async function stepUp(code: string, listener: Listener): Promise<void> {
  await sessionWrite('rotate', (signal) => listenOn('/api/auth/mfa/stepup', listener, { code }, signal))
}

export async function reauthWithPassword(password: string, listener: Listener): Promise<void> {
  await sessionWrite('rotate', (signal) => listenOnBusyFirst('POST', '/api/auth/reauth', listener, { password }, signal))
}

/** Admins only (ADR 0003 section 6): one code is a re-authentication and a step-up. */
export async function reauthWithTotp(code: string, listener: Listener): Promise<void> {
  await sessionWrite('rotate', (signal) => listenOn('/api/auth/reauth/totp', listener, { code }, signal))
}
