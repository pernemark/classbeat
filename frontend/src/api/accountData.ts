import { clearSubmittedInputs } from '../lib/submittedInput'
import { postGivingUp, postListening } from './client'
import { PROVIDER_READ_TIMEOUT_MS, type Listener, type Still } from './deadline'
import { sessionWrite } from './sessionWrites'

// The user's own data: all of it as a file, and all of it gone (ADR 0014, backend account/routes.py).

/**
 * Deletes the account (`POST /api/account/delete`, ADR 0014 section 3): the typed address goes
 * to the server, which checks it against the account's; recent authentication, and a step-up
 * once TOTP is set up. The caller runs it through the guard. It ends the session, like a sign-out.
 */
export async function deleteAccount(confirmEmail: string, listener: Listener): Promise<void> {
  await sessionWrite('out', (signal) =>
    postListening('/api/account/delete', { confirm_email: confirmEmail }, listener, signal),
  )
  clearSubmittedInputs()
}

/**
 * The user's own data as one JSON document (`POST /api/account/export`, ADR 0014 section 2: a POST so a
 * cross-site request cannot trigger it): recent authentication, and a step-up once TOTP is set up; the
 * caller runs it through the guard. 5 an hour (429). It only reads, and a large account takes its time:
 * given up when the reverse proxy would have ended it.
 */
export async function exportMyData(still?: Still): Promise<unknown> {
  return postGivingUp('/api/account/export', {}, undefined, PROVIDER_READ_TIMEOUT_MS, still)
}
