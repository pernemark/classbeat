import type { Operation } from '../api/jobs'

/** The button the user pressed for an undecided external write. */
export type Decision = 'check' | 'anyway'

export type OperationOutcome = 'found' | 'nothing' | 'decided' | 'still_unsure'

export const isDecided = (operation: Operation) => operation.state === 'succeeded' || operation.state === 'failed'

/**
 * The backend records `resolved_by = 'user'` for both buttons, so a failed row alone cannot tell the user's
 * own decision (Do it anyway) from a check that proved nothing arrived: the button pressed decides.
 */
export function outcomeOf(operation: Operation, which: Decision): OperationOutcome {
  if (operation.state === 'succeeded') return 'found'
  if (operation.state === 'failed') return which === 'anyway' ? 'decided' : 'nothing'
  return 'still_unsure'
}
