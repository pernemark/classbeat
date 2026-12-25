import { useCallback, useRef } from 'react'
import { SupersededError, type Listener } from '../../api/deadline'
import type { Turn } from '../../hooks/useWrite'
import { useAdminWrite } from './StepUp'

/**
 * The one way an admin write leaves the page: behind the step-up, and only while the form it was pressed in
 * is still there. A press may have to wait before its request goes out: for a look at an earlier one, for the
 * admin's code, for the session read before every write. The check is made after all of them, right before
 * the request (`Listener.still`), so a task may wait for anything and needs no check of its own. What is
 * already sent is not touched: its answer counts as before.
 */
export function useAdminSend() {
  const stepUp = useAdminWrite()
  const closed = useRef(0)

  /** Call it at the press, not after a wait: a form closed since then sends nothing. */
  const guarded = <T,>(task: (listener: Listener) => Promise<T>) => {
    const at = closed.current
    return (listener: Listener, turn: Turn): Promise<T> => {
      const still = () => {
        turn()
        if (at !== closed.current) throw new SupersededError()
      }
      const told: Listener = Object.assign((late: boolean) => {
        listener(late)
      }, { still })
      return stepUp(() => task(told), still)
    }
  }

  /** The form was closed while the page stays: what it has not sent yet is not sent any more. */
  const withdraw = useCallback(() => {
    closed.current += 1
  }, [])

  return { guarded, withdraw }
}
