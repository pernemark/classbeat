import { useCallback, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import { OutcomeUnknownError, type Listener } from '../../api/deadline'
import { useAction } from '../forms'

/** The answer is lost, or the session was replaced: by an earlier send of this very call, for all the page knows. */
function outcomeUnknown(error: unknown): boolean {
  return (
    error instanceof OutcomeUnknownError ||
    (error instanceof ApiError && error.status === 401 && error.reason === 'not_authenticated')
  )
}

/**
 * `useAction` for a call that changes two-factor or replaces the session (`api/mfa.ts`). While its
 * answer is late, `unknown` is true and the call stays open: an answer that comes is used and clears
 * it. When the answer is lost, `unknown` stays. Nothing more is sent while a call is open or its
 * outcome unknown; the page shows `UnknownOutcome` instead.
 */
export function useAccountChange() {
  const action = useAction()
  const [unknown, setUnknown] = useState(false)
  const [open, setOpen] = useState(false)
  const shut = useRef(false)
  const { run } = action

  const send = useCallback(
    async (task: (listener: Listener) => Promise<void>): Promise<void> => {
      if (shut.current) return
      shut.current = true
      setOpen(true)
      await run(async () => {
        try {
          await task(setUnknown)
        } catch (error) {
          if (outcomeUnknown(error)) {
            setUnknown(true)
            return
          }
          shut.current = false
          setOpen(false)
          setUnknown(false)
          throw error
        }
        shut.current = false
        setOpen(false)
      })
    },
    [run],
  )

  return { ...action, busy: action.busy || unknown, open, unknown, send }
}
