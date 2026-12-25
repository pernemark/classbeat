import { useRef, useState } from 'react'
import { adminError } from '../../api/admin'
import type { Listener } from '../../api/deadline'
import { useLook } from '../../hooks/useLook'
import { useWrite } from '../../hooks/useWrite'
import { useAdminSend } from './useAdminSend'

/** What the look found: the write left a trace, it has not so far, or the page cannot tell which. */
export type Trace = 'there' | 'not' | 'look'

export interface OneTimeSend<T, S> {
  task: (listener: Listener) => Promise<T>
  done: (answer: T) => void
  /** Whether what was read shows that the write went through. */
  judge: (seen: S) => Trace
  describe?: (error: unknown) => string | null
  /** The outcome became unknown: the answer is late, or lost. */
  unknown?: () => void
}

/**
 * An admin write whose answer exists only once (a new code). With no answer the page reads what there is
 * now, but never settles the write by it: the code may still come, and is shown when it does. `guard`:
 * the server would make a second one, so it is read once more before the same is sent again.
 */
export function useOneTimeWrite<S>({ read, show, guard = false }: { read: () => Promise<S>; show?: (seen: S) => void; guard?: boolean }) {
  const { guarded, withdraw } = useAdminSend()
  const write = useWrite({ repeat: 'lost' })
  const { verdict, look, forget } = useLook<S, Trace>(read)
  const judge = useRef<(seen: S) => Trace>(() => 'look')
  const sending = useRef(false)
  /** The last one had no answer in time and came after all. */
  const [came, setCame] = useState(false)
  // The server's own rule makes a second one impossible, or the state has been read: else nothing more.
  const busy = write.busy || (write.unknown && (verdict === null || verdict === 'checking' || verdict === 'unread'))

  const lookAgain = () =>
    look((seen) => {
      show?.(seen)
      return judge.current(seen)
    })

  /** Reads once more; false: the earlier one is there after all (or nothing could be read). */
  const stillNot = async () => {
    let not = false
    await look((seen) => {
      show?.(seen)
      const trace = judge.current(seen)
      not = trace === 'not'
      return trace
    })
    return not
  }

  const send = async <T,>({ task, done, judge: next, describe = adminError, unknown }: OneTimeSend<T, S>) => {
    if (busy || sending.current) return
    sending.current = true
    const guardedTask = guarded(task) // before the look below: a form closed or left during it sends nothing
    try {
      if (guard && write.lost && verdict === 'not' && !(await stillNot())) return
      forget()
      setCame(false)
      judge.current = next
      let waited = false
      const sent = await write.send(guardedTask, {
        done: (answer) => {
          forget()
          setCame(waited && answer !== null) // null: the answer carried nothing (`useApproval`)
          done(answer)
        },
        unknown: () => {
          waited = true
          unknown?.()
          void lookAgain()
        },
        describe,
      })
      if (sent === 'refused') forget()
    } finally {
      sending.current = false
    }
  }

  return {
    busy,
    error: write.error,
    clear: write.clear,
    unknown: write.unknown,
    lost: write.lost,
    verdict: write.unknown ? verdict : null,
    came,
    lookAgain: () => {
      void lookAgain()
    },
    send,
    withdraw,
  }
}

export type OneTimeWrite = Pick<ReturnType<typeof useOneTimeWrite>, 'lost' | 'verdict' | 'came' | 'lookAgain'>
