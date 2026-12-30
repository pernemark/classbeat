import { get, listening, postGivingUp, postListening, request } from './client'
import { count, flag, list, object, optionalText, strings, text } from './decode'
import type { Listener, Still } from './deadline'
import { sessionWrite } from './sessionWrites'
import { signedInOf, type SignedIn } from './signedIn'

// Endpoints of ADR 0019 (backend/src/classbeat/auth/passkey_*_routes.py). The credentials the
// browser makes travel as the `toJSON()` form of a PublicKeyCredential; the server verifies
// them. Nothing here ever holds a key: the list shows a label, dates and two facts.

export interface Passkey {
  id: string
  label: string
  transports: string[]
  /** Backup eligible: shown as "synced", else "this device only". */
  synced: boolean
  createdAt: string
  lastUsedAt: string | null
}

export interface PasskeyList {
  passkeys: Passkey[]
  /** CLASSBEAT_PASSKEYS. Off: the list can still be read and removed from. */
  enabled: boolean
  max: number
}

export type CredentialJson = Record<string, unknown>

function decodePasskey(value: unknown): Passkey {
  const row = object(value, 'passkey')
  return {
    id: text(row, 'id'),
    label: text(row, 'label'),
    transports: strings(row, 'transports'),
    synced: flag(row, 'synced'),
    createdAt: text(row, 'created_at'),
    lastUsedAt: optionalText(row, 'last_used_at'),
  }
}

export async function listPasskeys(signal?: AbortSignal): Promise<PasskeyList> {
  const body = object(await get('/api/auth/passkeys', signal), 'passkeys')
  return {
    passkeys: list(body, 'passkeys').map(decodePasskey),
    enabled: flag(body, 'enabled'),
    max: count(body, 'max'),
  }
}

export async function renamePasskey(id: string, label: string, listener: Listener): Promise<void> {
  await listening('PATCH', `/api/auth/passkeys/${encodeURIComponent(id)}`, listener, { body: { label } })
}

export async function removePasskey(id: string, listener: Listener): Promise<void> {
  await listening('DELETE', `/api/auth/passkeys/${encodeURIComponent(id)}`, listener)
}

/** The `publicKey` options of a ceremony, in the JSON form the browser parses. */
function optionsOf(answer: unknown): CredentialJson {
  return object(object(answer, 'passkey options').publicKey, 'publicKey')
}

// These three only store a challenge that ends by itself: a start with no answer is given up.
export const registerStart = async (still?: Still): Promise<CredentialJson> =>
  optionsOf(await postGivingUp('/api/auth/passkeys/register/start', {}, undefined, undefined, still))
export const signinStart = async (): Promise<CredentialJson> =>
  optionsOf(await postGivingUp('/api/auth/passkeys/signin/start'))
export const reauthStart = async (): Promise<CredentialJson> =>
  optionsOf(await postGivingUp('/api/auth/passkeys/reauth/start'))

/** The challenge is used up before the passkey is stored (`auth/passkey_register_routes.py`): never sent twice. */
export async function registerFinish(
  credential: CredentialJson,
  label: string | undefined,
  listener: Listener,
): Promise<void> {
  await postListening('/api/auth/passkeys/register/finish', { credential, ...(label ? { label } : {}) }, listener)
}

export async function signinFinish(credential: CredentialJson, listener: Listener): Promise<SignedIn> {
  const answer = await sessionWrite('in', (signal) =>
    postListening('/api/auth/passkeys/signin/finish', { credential }, listener, signal),
  )
  return signedInOf(answer)
}

/** Replaces the session, so it is never given up once sent (`deadline.ts`), but a newer sign-in drops it. */
export async function reauthFinish(credential: CredentialJson, listener: Listener): Promise<void> {
  await sessionWrite('rotate', (signal) =>
    request('POST', '/api/auth/passkeys/reauth/finish', { body: { credential }, listener, signal }),
  )
}
