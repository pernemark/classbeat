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
// A sign-out never drops another sign-out: both clear the cookie, and "everywhere" does more. Deleting the
// account is one of them.
//
// A check of who you are (password, code or passkey), and two-factor switched on, replaces the session and
// its cookie by a new one of the same user: `rotate`. It takes nobody's place, so it drops nothing. A newer
// sign-in or sign-out drops it: the page is about that one from then on, and the session that the check may
// have left behind is in Devices until it expires, like that of a dropped sign-in.
//
// Not here: signing out another device. It clears the cookie only when it ends the session it was sent with
// (`auth/routes.py`), and the page has no button for that one (`Devices.tsx`).
//
// Not guarded: a request sent with a session that ended by itself, by time, answers with a cleared cookie
// whatever it was for (`auth/middleware.py`). One that is still open after a new sign-in could sign that one
// out. It shows nobody else's data, and dropping every open request would lose writes that did act.
//
// Dropping stops a cookie that has not arrived. One that came with the answer's first bytes is there
// already, so whoever dropped a request must read the session before saying who is signed in (`sessionMark`).

type Kind = 'in' | 'out' | 'rotate'

const open = new Set<{ kind: Kind; controller: AbortController }>()
let signIns = 0
let drops = 0

/** How many sign-ins were sent and how many requests were dropped so far: compare two to see what happened between. */
export function sessionMark(): { signIns: number; drops: number } {
  return { signIns, drops }
}

/** Sends a write whose answer sets or clears the session cookie, and drops the open ones it takes the place of (`SupersededError`). */
export async function sessionWrite<T>(kind: Kind, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  for (const other of kind === 'rotate' ? [] : open) {
    if (kind === 'out' && other.kind === 'out') continue
    other.controller.abort()
    open.delete(other)
    drops += 1
  }
  if (kind === 'in') signIns += 1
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
