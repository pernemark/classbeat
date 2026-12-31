import { ApiError } from '../api/client'
import { NoAnswerError } from '../api/deadline'

/**
 * For a write sent with a `Listener`: it changed nothing, and the server has not decided against it. The session read
 * before it got no answer, or the server was busy. So the same may be asked for again.
 */
export function nothingDone(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 500 || error.status === 429
  return error instanceof NoAnswerError || error instanceof TypeError
}
