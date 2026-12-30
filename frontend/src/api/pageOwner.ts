import { forgetExample } from '../lib/exampleHandoff'
import { reloadPage } from '../lib/reloadPage'

// Whose page this is (#1708). Tabs share one session cookie, so somebody else can sign in while a page still
// shows the account of the one before. Every session read is told here (`client.ts`). When it names another
// account than the one shown, the page is loaded again: that ends every draft, dialog, waiting press and
// cached answer of the first user at once, and what is loaded is the other account's own view. Nothing is
// sent in between. The callers check nothing.
//
// Compared by user, never by session: a renewed or rotated session, or the same account in a second tab, is
// the same user. A read that finds nobody takes nothing away either: what the user has written is still there
// when they sign in again elsewhere, and the server refuses what nobody signed in sends.

/** Unsafe calls that are not about the account shown: signing in and out, and the forms of a signed-out visitor. */
const NOT_ABOUT_THE_OWNER: ReadonlySet<string> = new Set([
  '/api/auth/login',
  '/api/auth/passkeys/signin/start',
  '/api/auth/passkeys/signin/finish',
  '/api/auth/logout',
  '/api/auth/signup',
  '/api/auth/signup/confirm',
  '/api/auth/oauth/pending/email',
  '/api/auth/invite-request',
  '/api/auth/password/reset/request',
  '/api/auth/password/reset/info',
  '/api/auth/password/reset/complete',
  '/api/auth/email/revert',
  '/api/mail/unsubscribe/confirm', // the signed token in the mail says whose mail it is
])

/** Set for the page that is loaded next: another account was `FOUND`, and there the tab was `CLEARED` once more. */
const ARRIVED = 'classbeat.other-account'
const FOUND = 'found'
const CLEARED = 'cleared'
const AGAIN_MS = 5000

/** The account the page shows (null: none), and the one the last session read named. */
let owner: unknown = null
let seen: unknown = null
/** Goes up when a known user is not the one any more: what was pressed before is not sent. */
let changes = 0
let taken = false
let triedAt: number | null = null

/** Whether an unsafe call to `path` is sent only for the user who pressed. A path is, unless it is listed. */
export function isForOwner(path: string): boolean {
  return !NOT_ABOUT_THE_OWNER.has(path)
}

/** Said by whoever shows the session, and with null as soon as it holds no more: signed out, or a sign-in made here. */
export function pageBelongsTo(user: unknown): void {
  if (owner !== null && owner !== user) changes += 1
  owner = user
}

export const pageOwner = (): unknown => owner

/** The page is being loaded again for another account: nothing is sent or shown any more. */
export const isPageTaken = (): boolean => taken

/** Compare two to see whether the user changed between a press and its request. */
export const userChanges = (): number => changes

/** Whether what the last read brought (its CSRF token) is good for the account shown. */
export const isOwnerSeen = (): boolean => owner === null || seen === null || seen === owner

/**
 * A session read answered. `askedFor` is the page's owner when it was sent. False: it says nothing about the
 * user of this page now, so nothing of it may be kept.
 */
export function sessionSeen(user: unknown, askedFor: unknown, forOwner: boolean): boolean {
  if (askedFor !== owner) return false // the page has changed hands since, by a sign-in or a sign-out made here
  if (owner !== null && user !== null && user !== owner) {
    if (forOwner) takeOver()
    return false
  }
  if (seen !== null && seen !== user) changes += 1
  seen = user
  return true
}

function takeOver(): void {
  if (taken) return
  taken = true
  loadAgain()
}

/**
 * Loads a taken page again. For a press on one that is still there: the load can fail to happen (an answer
 * without a page), and the first user's content is then still shown. Not more often than `AGAIN_MS`, so that
 * a write that repeats by itself neither loops nor cuts off a load that is under way.
 */
export function loadAgain(): void {
  const now = Date.now()
  if (triedAt !== null && now - triedAt >= 0 && now - triedAt < AGAIN_MS) return
  triedAt = now
  clearTab(FOUND)
  forgetExample()
  reloadPage()
}

/** All of it is about what one user does in this tab: forms sent, keys of starts, a payment waited for. */
function clearTab(mark: string): void {
  try {
    window.sessionStorage.clear()
    window.sessionStorage.setItem(ARRIVED, mark)
  } catch {
    // Without storage nothing was kept, and the page changes without saying why.
  }
}

/** Whether this page was loaded because another account was found. True once. */
export function takeArrival(): boolean {
  try {
    const arrived = window.sessionStorage.getItem(ARRIVED) !== null
    window.sessionStorage.removeItem(ARRIVED)
    return arrived
  } catch {
    return false
  }
}

/** What loading a page does here. Exported for tests: they run many pages in one. */
export function startPage(): void {
  owner = null
  seen = null
  changes = 0
  taken = false
  triedAt = null
  try {
    // An answer that came while the page before was closing can have kept something of its user again. Once,
    // and before anything here reads or writes: a second load (`lib/chunkReload.ts`) keeps what this one wrote.
    if (window.sessionStorage.getItem(ARRIVED) === FOUND) clearTab(CLEARED)
  } catch {
    // Storage is blocked, or this is the build-time prerender.
  }
}

startPage()
