import { ApiError } from '../api/client'
import { errorMessage } from '../api/messages'
import {
  reauthStart,
  registerFinish,
  registerStart,
  signinFinish,
  signinStart,
  type CredentialJson,
} from '../api/passkeys'
import { SupersededError, type Listener } from '../api/deadline'
import type { SignedIn } from '../api/signedIn'
import { t } from '../i18n/t'
import { PromptCancelled } from './prompts'
import {
  createCredential,
  getCredential,
  PasskeyBrowserError,
  signalCurrentUserDetails,
  signalUnknownCredential,
  type CeremonyResult,
} from './webauthn'

// The three ceremonies of ADR 0019, each from the server's options to the server's verdict.
// The browser's dialog is the only place a user proves anything; a cancel is a PasskeyCancelled.

/**
 * Adds a passkey to the signed-in account. Run it through `guard()`: it needs recent auth and step-up. When
 * the page is left after the confirmation, the browser's dialog does not open, or its passkey is not sent.
 */
export async function registerPasskey(label: string | undefined, listener: Listener): Promise<void> {
  const options = await registerStart(listener.still)
  listener.still?.()
  const created = await createCredential(options)
  const rp = options.rp as { id?: string } | undefined
  try {
    await registerFinish(created.json, label, listener)
  } catch (error) {
    // Kept back: the passkey manager may drop what the server will never know.
    const kept = error instanceof PromptCancelled || error instanceof SupersededError
    if (kept && rp?.id && typeof created.json.id === 'string') void signalUnknownCredential(rp.id, created.json.id)
    throw error
  }
  const user = options.user as { id?: string; name?: string; displayName?: string } | undefined
  if (rp?.id && user?.id && user.name) {
    // Keeps the passkey manager's entry named like the account (a hint only).
    void signalCurrentUserDetails({
      rpId: rp.id,
      userId: user.id,
      name: user.name,
      displayName: user.displayName ?? user.name,
    })
  }
}

export interface SignInOutcome extends SignedIn {
  crossPlatform: boolean
}

/** A passkey the user chose for signing in, not sent yet. */
export interface PickedPasskey {
  options: CredentialJson
  got: CeremonyResult
}

/**
 * The browser's part of a passkey sign-in. `conditional` offers it through the email field's autofill
 * and waits for the user, who may take any time; `signal` stops that wait.
 */
export async function pickPasskey(
  mode: { conditional: boolean; signal?: AbortSignal } = { conditional: false },
): Promise<PickedPasskey> {
  const options = await signinStart()
  const got = await getCredential(options, {
    ...(mode.conditional ? { mediation: 'conditional' as const } : {}),
    ...(mode.signal ? { signal: mode.signal } : {}),
  })
  return { options, got }
}

/**
 * Sends the chosen passkey. A credential the server does not know (`passkey_unknown`) is reported to
 * the passkey manager so it can drop the entry, then the error goes on.
 */
export async function finishPasskey({ options, got }: PickedPasskey, listener: Listener): Promise<SignInOutcome> {
  try {
    return { ...(await signinFinish(got.json, listener)), crossPlatform: got.crossPlatform }
  } catch (error) {
    await reportUnknown(error, options, got)
    throw error
  }
}

async function reportUnknown(error: unknown, options: Record<string, unknown>, got: CeremonyResult): Promise<void> {
  if (!(error instanceof ApiError) || error.reason !== 'passkey_unknown') return
  const rpId = typeof options.rpId === 'string' ? options.rpId : null
  const id = typeof got.json.id === 'string' ? got.json.id : null
  if (rpId !== null && id !== null) await signalUnknownCredential(rpId, id)
}

/** The browser's part of proving recent authentication; `reauthFinish` then sends the result. */
export async function passkeyForReauth(): Promise<CeremonyResult['json']> {
  return (await getCredential(await reauthStart())).json
}

/** The sentence for a failed ceremony: the browser's own failures, else the API's reasons. */
export function passkeyErrorMessage(error: unknown): string {
  if (error instanceof PasskeyBrowserError) {
    if (error.kind === 'exists') return t('passkey.error.exists')
    if (error.kind === 'unsupported') return t('passkey.error.unsupported')
    return t('passkey.error.failed')
  }
  return errorMessage(error)
}
