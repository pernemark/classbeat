import { NoAnswerError } from '../api/deadline'

/** Why a read brought nothing: no answer before its deadline, or an answer (or a connection) that failed. */
export type ReadFailure = 'unanswered' | 'failed'

export function failureOf(error: unknown): ReadFailure {
  return error instanceof NoAnswerError ? 'unanswered' : 'failed'
}

/**
 * For a poll that already shows something: one unanswered read is only a slow one, so the page says
 * nothing and reads again. The next one in a row, or any other error, is not tolerated. Nothing is
 * tolerated before the first `answered`: then there is nothing to keep showing.
 */
export function slowPollGate(): { tolerate: (error: unknown) => boolean; answered: () => void } {
  let spare = false
  return {
    tolerate(error) {
      if (!spare || !(error instanceof NoAnswerError)) return false
      spare = false
      return true
    },
    answered() {
      spare = true
    },
  }
}
