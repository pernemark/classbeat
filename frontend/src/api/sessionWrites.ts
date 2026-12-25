import { SupersededError } from './deadline'

// Sign-in and sign-out answers carry the session cookie, and one can come long after the page stopped
// waiting for it (`keepListening`). The browser would then put it over the cookie of whatever the user
// did since: a slow sign-in as A over the one as B, a slow sign-out over a new sign-in. Nothing on the
// page can stop that but dropping the older request, so a newer one does.
//
// Dropping is safe for these calls only: the server may still act, and then
// - a dropped sign-in leaves a session whose cookie nobody holds (it is in Devices until it expires);
// - a dropped sign-out ends the old session, or leaves it for the new sign-in to replace
//   (`replacing_token` in `auth/signin_routes.py` and `passkey_signin_session.py`).
// A sign-out never drops another sign-out: both clear the cookie, and "everywhere" does more.

type Kind = 'in' | 'out'

const open = new Set<{ kind: Kind; controller: AbortController }>()

/** Sends a sign-in or a sign-out, and drops the open ones it takes the place of (`SupersededError`). */
export async function sessionWrite<T>(kind: Kind, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  for (const other of open) {
    if (kind === 'in' || other.kind === 'in') other.controller.abort()
  }
  const mine = { kind, controller: new AbortController() }
  const { signal } = mine.controller
  open.add(mine)
  try {
    const answer = await task(signal)
    if (signal.aborted) throw new SupersededError()
    return answer
  } catch (error) {
    throw signal.aborted ? new SupersededError() : error
  } finally {
    open.delete(mine)
  }
}
