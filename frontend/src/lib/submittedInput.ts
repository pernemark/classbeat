import type { DesignInput } from '../api/jobs'
import type { PickInput } from '../api/songs'

// The form's input is kept per job in this tab's session storage, so a failed or stopped design
// can be started again without typing the brief twice. Only the user's own form values are kept
// (no token, no password); storage can be blocked or full, so every access is guarded.

const PREFIX = 'classbeat.design-input.'
const PICK_PREFIX = 'classbeat.pick-input.'
const KEY_PREFIX = 'classbeat.design-again-key.'

export function rememberInput(jobId: string, input: DesignInput): void {
  try {
    window.sessionStorage.setItem(PREFIX + jobId, JSON.stringify(input))
  } catch {
    // Without storage the page offers the form again instead.
  }
}

export function recallInput(jobId: string): DesignInput | null {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + jobId)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const input = parsed as Partial<DesignInput>
    if (input.brief === undefined || input.music === undefined) return null
    if (typeof input.mowl_connection_id !== 'string') return null
    return input as DesignInput
  } catch {
    return null
  }
}

/** A key for one user action (`Idempotency-Key`: 16 to 64 of A-Za-z0-9_-). */
export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

/** The form of a song-picking job (`design_with_songs`), kept the same way. */
export function rememberPick(jobId: string, input: PickInput): void {
  try {
    window.sessionStorage.setItem(PICK_PREFIX + jobId, JSON.stringify(input))
  } catch {
    // Without storage the page falls back to what the song list says.
  }
}

export function recallPick(jobId: string): PickInput | null {
  try {
    const raw = window.sessionStorage.getItem(PICK_PREFIX + jobId)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const input = parsed as Partial<PickInput>
    if (input.brief === undefined || typeof input.mowl_connection_id !== 'string') return null
    return input as PickInput
  } catch {
    return null
  }
}

/** The keys when storage is blocked or full: without them a repeated press would start a second job. */
const heldKeys = new Map<string, string>()

/**
 * The key of one start (`scope`: what is started, and for what), so that a press repeated after a lost
 * answer, or after a reload of the page, returns the job the first press made instead of a second one.
 * It is kept until the start is known to have gone through (`hooks/useStart.ts`).
 */
export function actionKey(scope: string): string {
  const held = heldKeys.get(scope)
  if (held !== undefined) return held
  try {
    const kept = window.sessionStorage.getItem(KEY_PREFIX + scope)
    if (kept !== null && /^[A-Za-z0-9_-]{16,64}$/.test(kept)) return kept
  } catch {
    // Made below, and kept in memory.
  }
  const made = newIdempotencyKey()
  try {
    window.sessionStorage.setItem(KEY_PREFIX + scope, made)
  } catch {
    heldKeys.set(scope, made)
  }
  return made
}

export function dropActionKey(scope: string): void {
  heldKeys.delete(scope)
  try {
    window.sessionStorage.removeItem(KEY_PREFIX + scope)
  } catch {
    // Nothing to drop without storage.
  }
}

export function forgetInput(jobId: string): void {
  dropActionKey(jobId)
  try {
    window.sessionStorage.removeItem(PICK_PREFIX + jobId)
    window.sessionStorage.removeItem(PREFIX + jobId)
  } catch {
    // Nothing to forget without storage.
  }
}

/** Removes every remembered form input and key: on sign-out and when the session is gone. */
export function clearSubmittedInputs(): void {
  heldKeys.clear()
  try {
    const stale: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const name = window.sessionStorage.key(i)
      if (name !== null && (name.startsWith(PREFIX) || name.startsWith(PICK_PREFIX) || name.startsWith(KEY_PREFIX))) stale.push(name)
    }
    for (const name of stale) window.sessionStorage.removeItem(name)
  } catch {
    // Nothing to clear without storage.
  }
}
