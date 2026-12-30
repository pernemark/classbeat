import {
  ANSWER_TIMEOUT_MS,
  keepListening,
  OutcomeUnknownError,
  withDeadline,
  type Listener,
  type Still,
} from './deadline'
import { object, type JsonObject } from './decode'

/** An error answer from the API: HTTP status plus the machine-readable `detail.reason`. */
export class ApiError extends Error {
  readonly status: number
  readonly reason: string | null
  /** Seconds from `Retry-After` (429 and 503), when the server sent one. */
  readonly retryAfter: number | null
  readonly body: unknown

  constructor(status: number, reason: string | null, retryAfter: number | null, body: unknown) {
    super(reason ?? `Request failed (${String(status)})`)
    this.name = 'ApiError'
    this.status = status
    this.reason = reason
    this.retryAfter = retryAfter
    this.body = body
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const CSRF_HEADER = 'X-CSRF-Token'

// The token that applies to the next unsafe request (ADR 0003 section 4): the HMAC of the
// session id, or the anonymous cookie's value. It changes whenever the session rotates, so it
// is dropped after every successful unsafe request and fetched again on demand.
let csrfToken: string | null = null
/** Who the last session read was about (null: nobody), and how often that changed. */
let signedInAs: unknown = null
let userChanges = 0

export function rememberCsrfToken(token: string | null): void {
  csrfToken = token
}

async function readBody(response: Response): Promise<unknown> {
  const raw = await response.text()
  if (raw === '') return undefined
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return undefined
  }
}

function reasonOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('detail' in body)) return null
  const detail = (body as JsonObject).detail
  if (typeof detail === 'object' && detail !== null && 'reason' in detail) {
    const reason = (detail as JsonObject).reason
    return typeof reason === 'string' ? reason : null
  }
  return null
}

function retryAfterOf(response: Response): number | null {
  const value = Number(response.headers.get('Retry-After'))
  return Number.isFinite(value) && value > 0 ? value : null
}

// A lock timeout in the server's general limit answers 503 `busy` with a short Retry-After (#998):
// the request was not served and may be repeated. Reading the session is safe to repeat, and it is
// the page's first call: without a repeat a single busy answer leaves "Cannot reach the server".
const SESSION_BUSY_RETRIES = 2
const SESSION_BUSY_MAX_WAIT_SECONDS = 5

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError')
}

/** Waits, or rejects with the signal's reason at once when it aborts. */
function pause(seconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal))
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      if (signal) reject(abortReason(signal))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, seconds * 1000)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function tokenOf(session: JsonObject): string | null {
  return typeof session.csrf_token === 'string' ? session.csrf_token : null
}

const userOf = ({ user }: JsonObject) => (typeof user === 'object' && user !== null ? (user as JsonObject).id : null)

/** GET /api/auth/session raw; also refreshes the remembered CSRF token. */
export async function fetchSessionJson(signal?: AbortSignal): Promise<JsonObject> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch('/api/auth/session', {
      headers: { Accept: 'application/json' },
      signal,
    })
    const body = await readBody(response)
    if (response.ok) {
      const session = object(body, 'session')
      csrfToken = tokenOf(session)
      if (userOf(session) !== signedInAs) userChanges += 1
      signedInAs = userOf(session)
      return session
    }
    const why = reasonOf(body)
    if (response.status === 503 && why === 'busy' && attempt < SESSION_BUSY_RETRIES) {
      await pause(Math.min(retryAfterOf(response) ?? 1, SESSION_BUSY_MAX_WAIT_SECONDS), signal)
      continue
    }
    throw new ApiError(response.status, why, null, body)
  }
}

/** The session read a page waits for: given up at the deadline, unlike the one before a write. */
export function readSessionJson(signal?: AbortSignal): Promise<JsonObject> {
  return withDeadline(fetchSessionJson, undefined, signal)
}

// Uses the token its own read returned, never the shared one read back afterwards: another
// request may finish meanwhile and drop it. A token that is stale by the time it is sent gets one
// CSRF 403 and a fresh read in `request()`.
async function currentCsrfToken(signal?: AbortSignal): Promise<string> {
  const token = csrfToken ?? tokenOf(await fetchSessionJson(signal))
  if (token === null) throw new ApiError(500, 'no_csrf_token', null, undefined)
  return token
}

/** For the text of a second try: the single-use link was refused, perhaps because the first one used it. */
export function isUsedLink(error: unknown): boolean {
  return error instanceof ApiError && error.reason === 'invalid_token'
}

export interface RequestOptions {
  body?: unknown
  /** Extra request headers (an `Idempotency-Key`); never CSRF or content type. */
  headers?: Record<string, string>
  signal?: AbortSignal
  /** Gives up with `NoAnswerError` after this long, the CSRF read and the retries included (`deadline.ts`). */
  timeoutMs?: number
  /**
   * For a call the server may have acted on (`keepListening`): never given up once it is sent, told here
   * when its answer is late, and `OutcomeUnknownError` when it is lost. Only the CSRF read before it, which
   * changes nothing, has the deadline.
   */
  listener?: Listener
  /** `Listener.still` for a call without a listener. */
  still?: Still
  /**
   * With `listener`: the reasons this route gives with a 5xx only when it has changed nothing (`busy`, or
   * "MOWL cannot be reached"). List one only after reading the route; any other 5xx is an unknown outcome.
   */
  refusals?: readonly string[]
  /** The status of an answer that went through, for a route that says with it whether it made something new. */
  answered?: (status: number) => void
}

/**
 * One API call. Unsafe methods carry `X-CSRF-Token`; a 403 that blames the token is retried
 * once with a fresh one (the session may have rotated). A 401 (a request in flight while the
 * session rotated, ADR 0003 section 3) is repeated once after refetching the session, for safe
 * methods only: a 401 to an unsafe request can mean that an earlier send of it acted (it replaced
 * the session), and an unsafe request across a rotation gets the CSRF 403 handled above. Returns the
 * parsed JSON, or `undefined` for an empty answer. Anything but 2xx throws an `ApiError`.
 */
export async function request(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<unknown> {
  const { timeoutMs, ...rest } = options
  if (timeoutMs === undefined) return send(method, path, rest)
  return withDeadline((signal) => send(method, path, { ...rest, signal }), timeoutMs, rest.signal)
}

async function send(
  method: string,
  path: string,
  options: Omit<RequestOptions, 'timeoutMs'>,
): Promise<unknown> {
  const unsafe = !SAFE_METHODS.has(method)
  let csrfRetried = false
  let sessionRetried = false
  // What a user pressed is not sent once they signed out or somebody else is signed in. Not for signing in and out.
  const pressedAt = signedInAs === null || path.startsWith('/api/auth/') ? null : userChanges
  for (;;) {
    const headers: Record<string, string> = { Accept: 'application/json', ...options.headers }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (unsafe) {
      headers[CSRF_HEADER] = await (options.listener
        ? withDeadline(currentCsrfToken)
        : currentCsrfToken(options.signal))
      if (options.listener && pressedAt !== null && pressedAt !== userChanges) throw new ApiError(401, 'not_authenticated', null, null)
      options.listener?.still?.()
      options.still?.()
    }
    const exchange = async () => {
      const answer = await fetch(path, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: options.signal,
      })
      return { response: answer, body: await readBody(answer) }
    }
    const { response, body } = await (options.listener ? keepListening(exchange, options.listener) : exchange())
    if (response.ok) {
      if (unsafe) csrfToken = null
      options.answered?.(response.status)
      return body
    }
    const reason = reasonOf(body)
    // A proxy's 502 or 504, or an error after the change was stored, unless the call knows the reason.
    // The security check runs before anything else, so a 503 of its own is a refusal (`auth/captcha.py`).
    const refused = reason !== null && ['captcha_unavailable', ...(options.refusals ?? [])].includes(reason)
    if (options.listener && response.status >= 500 && !refused) {
      throw new OutcomeUnknownError()
    }
    if (unsafe && !csrfRetried && response.status === 403 && reason?.startsWith('csrf_token')) {
      csrfRetried = true
      csrfToken = null
      continue
    }
    if (
      response.status === 401 &&
      !unsafe &&
      !sessionRetried &&
      !options.signal?.aborted
    ) {
      sessionRetried = true
      try {
        await fetchSessionJson(options.signal)
        continue
      } catch {
        // The session cannot be read: report the original 401.
      }
    }
    throw new ApiError(response.status, reason, retryAfterOf(response), body)
  }
}

/**
 * A read. It always has a deadline (`NoAnswerError`): a page that waits for one would else say
 * "Loading" for ever (#1649). It changes nothing, so it may be given up and repeated.
 */
export function get(path: string, signal?: AbortSignal, timeoutMs: number = ANSWER_TIMEOUT_MS): Promise<unknown> {
  return request('GET', path, { signal, timeoutMs })
}

export function post(
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<unknown> {
  return request('POST', path, { body: body ?? {}, headers })
}

/** A lock timeout before the route's own work, or no free slot for a password hash: nothing was done. */
const BUSY = ['busy'] as const

/**
 * A write whose answer is waited for however long it takes, and whose 503 `busy` always comes before it
 * acts (`RequestOptions`). `signal` is only for `sessionWrites.ts`.
 */
export function postListening(path: string, body: unknown, listener: Listener, signal?: AbortSignal): Promise<unknown> {
  return request('POST', path, { body, listener, signal, refusals: BUSY })
}

/** The same with another method, other headers, or more `refusals` than `busy`. */
export function listening(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  listener: Listener,
  { body, headers, refusals = [], answered }: Pick<RequestOptions, 'body' | 'headers' | 'refusals' | 'answered'> = {},
): Promise<unknown> {
  return request(method, path, { body, headers, listener, answered, refusals: [...BUSY, ...refusals] })
}

/** A POST that changes nothing when it is lost: given up at the deadline, so it may be repeated. */
export function postGivingUp(
  path: string,
  body: unknown = {},
  signal?: AbortSignal,
  timeoutMs: number = ANSWER_TIMEOUT_MS,
  still?: Still,
): Promise<unknown> {
  return request('POST', path, { body, signal, timeoutMs, still })
}

export function del(path: string): Promise<unknown> {
  return request('DELETE', path)
}
