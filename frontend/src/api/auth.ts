import { resolveBrowserLocale } from '../i18n/locales'
import { clearSubmittedInputs } from '../lib/submittedInput'
import { captchaField, decodeCaptcha, type CaptchaConfig } from './captcha'
import { del, get, post, postGivingUp, postListening, readSessionJson } from './client'
import type { Listener } from './deadline'
import {
  flag,
  list,
  object,
  optionalText,
  strings,
  text,
} from './decode'
import { sessionWrite } from './sessionWrites'
import { signedInOf, type SignedIn } from './signedIn'

export type { CaptchaAction, CaptchaConfig } from './captcha'

// Endpoints of ADR 0003 (backend/src/classbeat/auth/*_routes.py); two-factor and "confirm it is you"
// are in `mfa.ts`. Every answer is decoded and checked here, so pages only see typed values. A write that
// takes a `Listener` is never given up once sent (`deadline.ts`); its page says what may have happened.

export interface SessionUser {
  id: string
  email: string
  /** `admin` only while the session has passed TOTP within 12 hours. */
  role: string
  /** The saved language, or null to follow the browser (ADR 0023). */
  locale: string | null
}

export interface SessionDetails {
  /** Another one after a new sign-in, so a page can tell whether its sign-in went through. */
  id: string
  expiresAt: string
  recentAuth: boolean
  mfa: boolean
  stepup: boolean
  /** An admin account whose TOTP check is missing or lapsed: `role` is `user` until it passes. */
  adminPendingMfa: boolean
}

export interface SessionState {
  authenticated: boolean
  user: SessionUser | null
  session: SessionDetails | null
  /** The languages the server offers, signed in or not. */
  locales: string[]
  /** Turnstile on the four anonymous auth forms (ADR 0025 section 11), or null while it is off. */
  captcha: CaptchaConfig | null
  /** CLASSBEAT_PASSKEYS (ADR 0019 section 1): whether the sign-in page offers passkeys. */
  passkeys: boolean
}

export async function getSession(signal?: AbortSignal): Promise<SessionState> {
  const body = await readSessionJson(signal)
  const authenticated = flag(body, 'authenticated')
  const locales = body.locales === undefined ? [] : strings(body, 'locales')
  const captcha = decodeCaptcha(body.captcha)
  const passkeys = body.passkeys === true
  if (!authenticated) return { authenticated, user: null, session: null, locales, captcha, passkeys }
  const user = object(body.user, 'user')
  const session = object(body.session, 'session')
  return {
    authenticated,
    user: {
      id: text(user, 'id'),
      email: text(user, 'email'),
      role: text(user, 'role'),
      locale: optionalText(user, 'locale'),
    },
    session: {
      id: text(session, 'id'),
      expiresAt: text(session, 'expires_at'),
      recentAuth: flag(session, 'recent_auth'),
      mfa: flag(session, 'mfa'),
      stepup: flag(session, 'stepup'),
      adminPendingMfa: flag(session, 'admin_pending_mfa'),
    },
    locales,
    captcha,
    passkeys,
  }
}

export async function signUp(input: {
  email: string
  password: string
  inviteCode: string
  captchaToken?: string | null
}, listener: Listener): Promise<void> {
  await postListening('/api/auth/signup', {
    email: input.email,
    password: input.password,
    invite_code: input.inviteCode === '' ? null : input.inviteCode,
    locale: resolveBrowserLocale(),
    ...captchaField(input.captchaToken),
  }, listener)
}

export async function confirmSignUp(token: string, password: string | null, listener: Listener): Promise<void> {
  await postListening('/api/auth/signup/confirm', { token, password }, listener)
}

export async function login(
  email: string,
  password: string,
  captchaToken: string | null,
  listener: Listener,
): Promise<SignedIn> {
  const answer = await sessionWrite('in', (signal) =>
    postListening('/api/auth/login', { email, password, ...captchaField(captchaToken) }, listener, signal),
  )
  return signedInOf(answer)
}

export async function logout(listener: Listener): Promise<void> {
  await sessionWrite('out', (signal) => postListening('/api/auth/logout', {}, listener, signal))
  clearSubmittedInputs()
}

export async function logoutAll(listener: Listener): Promise<void> {
  await sessionWrite('out', (signal) => postListening('/api/auth/logout-all', {}, listener, signal))
  clearSubmittedInputs()
}

// --- password change (the reset is in `passwordReset.ts`) ---------------------------------

export async function changePassword(newPassword: string): Promise<void> {
  await post('/api/auth/password/change', { new_password: newPassword })
}

// --- email -----------------------------------------------------------------------------

export async function requestEmailChange(newEmail: string): Promise<void> {
  await post('/api/auth/email/change', { new_email: newEmail })
}

export async function confirmEmailChange(token: string, listener: Listener): Promise<string> {
  const body = object(await postListening('/api/auth/email/confirm', { token }, listener), 'email change')
  return text(body, 'email')
}

/** The "this wasn't me" link of the notice to the old address (#1265): public, POST only. */
export async function revertEmailChange(token: string, listener: Listener): Promise<void> {
  await postListening('/api/auth/email/revert', { token }, listener)
}

// --- linked sign-in methods ------------------------------------------------------------

export interface Identity {
  id: string
  provider: string
  createdAt: string
}

export interface IdentitiesState {
  identities: Identity[]
  hasPassword: boolean
  /** Providers that are switched on, whether linked or not. */
  available: string[]
}

export async function getIdentities(signal?: AbortSignal): Promise<IdentitiesState> {
  const body = object(await get('/api/auth/identities', signal), 'identities')
  return {
    identities: list(body, 'identities').map((row) => {
      const item = object(row, 'identity')
      return {
        id: text(item, 'id'),
        provider: text(item, 'provider'),
        createdAt: text(item, 'created_at'),
      }
    }),
    hasPassword: flag(body, 'has_password'),
    available: strings(body, 'available'),
  }
}

export async function unlinkIdentity(id: string): Promise<void> {
  await del(`/api/auth/identities/${encodeURIComponent(id)}`)
}

// --- OAuth -----------------------------------------------------------------------------

export async function getOAuthProviders(signal?: AbortSignal): Promise<string[]> {
  const body = object(await get('/api/auth/oauth/providers', signal), 'providers')
  return strings(body, 'providers')
}

/** `sign_in` never creates an account; only `sign_up` does, and only it carries an invite (#617). */
export type OAuthPurpose = 'sign_in' | 'sign_up' | 'link' | 'reauth'

/**
 * The provider's authorization URL; the caller sends the browser there. The server only prepares the round
 * trip (`auth/oauth_routes.py`), whatever the purpose, so a start with no answer is given up.
 */
export async function startOAuth(
  provider: string,
  purpose: OAuthPurpose,
  extra: { inviteCode?: string; returnTo?: string } = {},
): Promise<string> {
  const body = object(
    await postGivingUp(`/api/auth/oauth/${encodeURIComponent(provider)}/start`, {
      purpose,
      invite_code: extra.inviteCode ? extra.inviteCode : null,
      return_to: extra.returnTo ?? null,
      locale: resolveBrowserLocale(),
    }),
    'oauth start',
  )
  return text(body, 'authorization_url')
}

export interface PendingSignup {
  pending: boolean
  provider: string | null
  awaitingEmail: boolean
}

export async function getPendingSignup(signal?: AbortSignal): Promise<PendingSignup> {
  const body = object(await get('/api/auth/oauth/pending', signal), 'pending')
  return {
    pending: flag(body, 'pending'),
    provider: optionalText(body, 'provider'),
    awaitingEmail: body.awaiting_email === true,
  }
}

export async function submitPendingEmail(
  email: string,
  captchaToken: string | null,
  listener: Listener,
): Promise<void> {
  await postListening(
    '/api/auth/oauth/pending/email',
    { email, locale: resolveBrowserLocale(), ...captchaField(captchaToken) },
    listener,
  )
}

// --- devices, deletion and export ---------------------------------------------------------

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

/** Signs out one of the user's own devices (`DELETE /api/auth/sessions/{id}`). */
export async function signOutDevice(id: string): Promise<void> {
  await del(`/api/auth/sessions/${encodeURIComponent(id)}`)
}

/**
 * Deletes the account (`POST /api/account/delete`, ADR 0014 section 3): the typed address goes
 * to the server, which checks it against the account's; recent authentication, and a step-up
 * once TOTP is set up. The caller runs it through the guard.
 */
export async function deleteAccount(confirmEmail: string): Promise<void> {
  await post('/api/account/delete', { confirm_email: confirmEmail })
  clearSubmittedInputs()
}

/**
 * The user's own data as one JSON document (`POST /api/account/export`, ADR 0014 section 2: a POST so a cross-site request cannot trigger it):
 * recent authentication, and a step-up once TOTP is set up; the caller runs it through the
 * guard. 5 a hour (429).
 */
export async function exportMyData(): Promise<unknown> {
  return post('/api/account/export')
}
