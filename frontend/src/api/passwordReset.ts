import { captchaField } from './captcha'
import { postGivingUp, postListening } from './client'
import type { Listener } from './deadline'
import { list, object, text } from './decode'

// The password reset (ADR 0003, backend/src/classbeat/auth/reset_routes.py): ask for a link, see what the
// link's account has, and choose a new password.

export async function requestPasswordReset(
  email: string,
  captchaToken: string | null,
  listener: Listener,
): Promise<void> {
  await postListening('/api/auth/password/reset/request', { email, ...captchaField(captchaToken) }, listener)
}

export interface LinkedMethod {
  id: string
  provider: string
}

export interface ResetPasskey {
  id: string
  label: string
}

export interface ResetInfo {
  methods: LinkedMethod[]
  /** Listed whatever the passkeys flag says: a reset must show a planted passkey (ADR 0019 section 9). */
  passkeys: ResetPasskey[]
}

/** Reads although it is a POST (the token stays out of the address): it uses nothing up, so it may be repeated. */
export async function resetInfo(token: string, signal?: AbortSignal): Promise<ResetInfo> {
  const body = object(await postGivingUp('/api/auth/password/reset/info', { token }, signal), 'reset info')
  const methods = list(body, 'methods').map((row) => {
    const item = object(row, 'method')
    return { id: text(item, 'id'), provider: text(item, 'provider') }
  })
  const passkeys = list(body, 'passkeys').map((row) => {
    const item = object(row, 'passkey')
    return { id: text(item, 'id'), label: text(item, 'label') }
  })
  return { methods, passkeys }
}

/** `keepMethods`: the listed methods the user left unticked. The server deletes every other
 * linked method, so one linked after the page loaded never survives the reset (#639). `keepPasskeys` is the same for the passkeys the page listed. */
export async function completeReset(
  token: string,
  password: string,
  keepMethods: string[],
  keepPasskeys: string[],
  listener: Listener,
): Promise<void> {
  await postListening(
    '/api/auth/password/reset/complete',
    { token, password, keep_methods: keepMethods, keep_passkeys: keepPasskeys },
    listener,
  )
}
