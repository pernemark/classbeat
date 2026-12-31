import { countSlow, SLOW_AFTER_MS } from './slow'

// A request the server never answers (a dropped connection, a stopped container) leaves `fetch`
// pending for minutes: the button that sent it stays disabled and the page says nothing (#1608).
// What the page may do about it depends on the call, so there are two ways, and a call that chooses
// neither waits as before:
// - `withDeadline` gives the call up. Only for one that changes nothing when it is lost.
// - `keepListening` never gives it up: the server may have acted, and its late answer still counts.

/** A little over the database's 30 s statement limit, so a slow server's own error comes first. */
export const ANSWER_TIMEOUT_MS = 35_000

/**
 * For a read the server answers only after asking MOWL or Spotify: a token refresh (lock wait and
 * timeout, about 30 s) can come before the provider's own request (up to 30 s). The reverse proxy
 * ends any request at 60 s (`proxy_read_timeout`, `docs/runbooks/swag-classbeat.subdomain.conf`),
 * so this is a little over that: the proxy's own answer comes first, and the deadline is for a
 * connection that brings nothing at all.
 */
export const PROVIDER_READ_TIMEOUT_MS = 65_000

/** Given up at the deadline. Nothing was changed, so trying again is right. */
export class NoAnswerError extends Error {
  constructor() {
    super('no answer')
    this.name = 'NoAnswerError'
  }
}

/** The request was sent and its answer is lost: the server may have acted. Trying again may not work. */
export class OutcomeUnknownError extends Error {
  constructor() {
    super('outcome unknown')
    this.name = 'OutcomeUnknownError'
  }
}

/** Reads the answer of a write that went through. One that cannot be read says nothing, like a lost one. */
export function readAnswer<T>(answer: unknown, decode: (answer: unknown) => T): T {
  try {
    return decode(answer)
  } catch {
    throw new OutcomeUnknownError()
  }
}

/** Dropped by the page itself, because a newer sign-in or sign-out took its place (`sessionWrites.ts`): nothing to say. */
export class SupersededError extends Error {
  constructor() {
    super('superseded')
    this.name = 'SupersededError'
  }
}

/** Told `true` when an answer is late, and `false` if it then comes. */
export interface Listener {
  (late: boolean): void
  still?: Still
}

/** Asked right before the request goes out, after everything it had to wait for: throws to keep it back. */
export type Still = () => void

/**
 * Runs `task` with a signal that aborts at the deadline (or with the caller's `outer` signal), and
 * rejects with `NoAnswerError` at the deadline even when the task ignores its signal.
 */
export async function withDeadline<T>(
  task: (signal: AbortSignal) => Promise<T>,
  ms: number = ANSWER_TIMEOUT_MS,
  outer?: AbortSignal,
): Promise<T> {
  if (outer?.aborted === true) return task(outer)
  const deadline = new AbortController()
  // Not `AbortSignal.any`: Safari before 17.4 does not have it.
  const passOn = () => {
    deadline.abort(outer?.reason)
  }
  outer?.addEventListener('abort', passOn, { once: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new NoAnswerError()
      reject(error)
      deadline.abort(error)
    }, ms)
  })
  try {
    return await Promise.race([task(deadline.signal), expired])
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', passOn)
  }
}

/**
 * For a page that asks again by itself what became of a write (a poll): runs `task` with a listener and
 * rejects with `OutcomeUnknownError` as soon as the answer is late. The request goes on; its answer is dropped.
 */
export function untilLate<T>(task: (listener: Listener) => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    task((late) => {
      if (late) reject(new OutcomeUnknownError())
    }).then(resolve, reject)
  })
}

/** Waits for `exchange` (one request and its answer) however long it takes; losing it is `OutcomeUnknownError`. */
export async function keepListening<T>(
  exchange: () => Promise<T>,
  listener: Listener,
  ms: number = ANSWER_TIMEOUT_MS,
): Promise<T> {
  let late = false
  // The page's own line while it waits (#1727): until the listener's late state takes over, or the answer.
  let uncount: (() => void) | undefined
  const slow = setTimeout(() => {
    uncount = countSlow()
  }, SLOW_AFTER_MS)
  const settled = () => {
    clearTimeout(slow)
    uncount?.()
  }
  const timer = setTimeout(() => {
    late = true
    settled()
    listener(true)
  }, ms)
  let answer: T
  try {
    answer = await exchange()
  } catch {
    throw new OutcomeUnknownError()
  } finally {
    clearTimeout(timer)
    settled()
  }
  if (late) listener(false)
  return answer
}
