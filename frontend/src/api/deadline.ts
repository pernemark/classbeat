// A request the server never answers (a dropped connection, a stopped container) leaves `fetch`
// pending for minutes: the button that sent it stays disabled and the page says nothing (#1608).
// A deadline turns that into an error the page words, and its button works again.

/** A little over the database's 30 s statement limit, so a slow server's own error comes first. */
export const ANSWER_TIMEOUT_MS = 35_000

/** No answer within the deadline. The server may still have acted, so only a request that is safe to send again gets one. */
export class NoAnswerError extends Error {
  constructor() {
    super('no answer')
    this.name = 'NoAnswerError'
  }
}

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
