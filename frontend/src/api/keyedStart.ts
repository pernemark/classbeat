import { listening } from './client'
import { readAnswer, type Listener } from './deadline'

/**
 * The server answered a start with something an earlier press made that is over by now: this press started
 * nothing. The server keeps a key for as long as its job and answers it with that job whatever became of it
 * since (`jobs/user.py create`), so a kept key can bring back a job of days ago. A job that was just made is
 * `queued` in the answer, which is read in the transaction that made it: only an earlier one can be over.
 */
export class EndedStartError extends Error {
  /** Where it can be seen; null when the answer does not say. */
  readonly classId: string | null
  /** It did what it was started for; else it failed, was stopped or ran out of time. */
  readonly finished: boolean
  constructor(classId: string | null, finished: boolean) {
    super('an earlier start has ended')
    this.name = 'EndedStartError'
    this.classId = classId
    this.finished = finished
  }
}

export interface KeyedStart {
  body: object
  key: string
  /** `RequestOptions.refusals`. */
  refusals?: readonly string[]
}

/**
 * Sends a start under its key. Every start goes through here, so that none can take an earlier job for its
 * own: `ended` looks at the answer (`repeated`: the server had the key already, 200 and not 201) and throws
 * `EndedStartError` when what it names is over.
 */
export async function keyedStart<T>(
  path: string,
  { body, key, refusals }: KeyedStart,
  listener: Listener,
  decode: (answer: unknown) => T,
  ended: (answer: T, repeated: boolean) => void | Promise<void>,
): Promise<T> {
  let repeated = false
  const raw = await listening('POST', path, listener, {
    body,
    headers: { 'Idempotency-Key': key },
    refusals,
    answered: (status) => {
      repeated = status === 200
    },
  })
  const answer = readAnswer(raw, decode)
  await ended(answer, repeated)
  return answer
}
