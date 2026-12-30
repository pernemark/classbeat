import { resolveBrowserLocale } from '../i18n/locales'
import { clearSubmittedInputs } from '../lib/submittedInput'
import { captchaField, decodeCaptcha, type CaptchaConfig } from './captcha'
import { get, listening, postGivingUp, postListening, readSessionJson } from './client'
import type { Listener, Still } from './deadline'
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
// are in `mfa.ts`, devices in `devices.ts`, export and deletion in `accountData.ts`. Every answer is
// decoded and checked here, so pages only see typed values. A write that takes a `Listener` is never
// given up once sent (`deadline.ts`); its page says what may have happened.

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

export async function changePassword(newPassword: string, listener: Listener): Promise<void> {
  await postListening('/api/auth/password/change', { new_password: newPassword }, listener)
}

// --- email -----------------------------------------------------------------------------

export async function requestEmailChange(newEmail: string, listener: Listener): Promise<void> {
  await postListening('/api/auth/email/change', { new_email: newEmail }, listener)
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

export async function unlinkIdentity(id: string, listener: Listener): Promise<void> {
  await listening('DELETE', `/api/auth/identities/${encodeURIComponent(id)}`, listener)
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
  still?: Still,
): Promise<string> {
  const body = object(
    await postGivingUp(
      `/api/auth/oauth/${encodeURIComponent(provider)}/start`,
      {
        purpose,
        invite_code: extra.inviteCode ? extra.inviteCode : null,
        return_to: extra.returnTo ?? null,
        locale: resolveBrowserLocale(),
      },
      undefined,
      undefined,
      still,
    ),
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
