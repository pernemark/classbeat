import { ApiError } from '../../api/client'
import { OutcomeUnknownError } from '../../api/deadline'
import { useWrite } from '../../hooks/useWrite'

/** The answer is lost, or the session was replaced: by an earlier send of this very call, for all the page knows. */
function outcomeUnknown(error: unknown): boolean {
  return (
    error instanceof OutcomeUnknownError ||
    (error instanceof ApiError && error.status === 401 && error.reason === 'not_authenticated')
  )
}

/**
 * `useWrite` for a call that changes two-factor or replaces the session (`api/mfa.ts`). Nothing more is
 * sent while a call is open or its outcome unknown; the page shows `UnknownOutcome` instead.
 */
export function useAccountChange() {
  return useWrite({ isUnknown: outcomeUnknown })
}
