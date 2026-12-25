import { useRef, useState } from 'react'
import { adminError } from '../../api/admin'
import { SupersededError, type Listener } from '../../api/deadline'
import { useLook } from '../../hooks/useLook'
import { useWrite } from '../../hooks/useWrite'
import { useAdminSend } from './useAdminSend'

/** What the look found: the write left a trace, it has not so far, or the page cannot tell which. */
export type Trace = 'there' | 'not' | 'look'

export interface OneTimeSend<T, S> {
  task: (listener: Listener) => Promise<T>
  done: (answer: T) => void
  /** The id of the row that shows that the write went through; `before`: those that are not it. */
  row: (seen: S, before: ReadonlySet<string>) => string | undefined
  /** The rows there were before it; null: not known, so nothing can be told from the look. */
  before: ReadonlySet<string> | null
  /** What `read` is asked for, and the words the notice needs. */
  id?: string
  params?: Record<string, string>
  describe?: (error: unknown) => string | null
  /** The outcome became unknown: the answer is late, or lost. */
  unknown?: () => void
}

/** A write whose outcome is unknown, and what the last look at it found. */
interface Doubt<S> {
  row: OneTimeSend<unknown, S>['row']
  before: Set<string> | null
  id: string
  params: Record<string, string>
  trace: Trace
  found?: string
}

/**
 * An admin write whose answer exists only once (a new code). With no answer the page reads what there is
 * now, but never settles the write by it: the code may still come, and is shown when it does. `guard`:
 * the server would make a second one, so right before anything is sent every earlier one with no answer is
 * looked for, and the first that is there is reported instead. A lost one's notice stays until a later press
 * goes through, not when that is refused, cancelled or kept back.
 */
export function useOneTimeWrite<S>({ read, show, guard = false }: { read: (id: string) => Promise<S>; show?: (seen: S) => void; guard?: boolean }) {
  const { guarded, withdraw } = useAdminSend()
  const write = useWrite({ repeat: 'lost' })
  /** The one the notice is about. */
  const subject = useRef<Doubt<S> | null>(null)
  const { verdict, look, forget, say } = useLook<S, Trace>(() => read(subject.current?.id ?? ''))
  /** With `guard`: no answer, and not reported to be there. And the rows that were reported. */
  const doubted = useRef(new Set<Doubt<S>>())
  const reported = useRef(new Set<string>())
  const sending = useRef(false)
  const [params, setParams] = useState<Record<string, string>>({})
  /** A lost one is still to be told of, whatever was sent since. */
  const [left, setLeft] = useState(false)
  /** The last one had no answer in time and came after all. */
  const [came, setCame] = useState(false)
  const told = write.unknown || (left && (!write.busy || verdict === 'checking'))
  // The server's own rule makes a second one impossible, or the state has been read: else nothing more.
  const busy = write.busy || (told && (verdict === null || verdict === 'checking' || verdict === 'unread'))

  const about = (one: Doubt<S>) => {
    subject.current = one
    setParams(one.params)
  }
  const judge = (one: Doubt<S>, seen: S): Trace => {
    one.found = one.before === null ? undefined : one.row(seen, one.before)
    one.trace = one.before === null ? 'look' : one.found === undefined ? 'not' : 'there'
    return one.trace
  }
  const lookAgain = async () => {
    const one = subject.current
    if (one === null) return
    await look((seen) => {
      show?.(seen)
      return judge(one, seen)
    })
  }

  /** The admin has read that it is there, or that only they can tell. Its row answers no other doubt. */
  const settle = (one: Doubt<S>) => {
    doubted.current.delete(one)
    if (one.found === undefined) return
    reported.current.add(one.found)
    for (const other of doubted.current) other.before?.add(one.found)
  }

  /** Looks for every earlier one; false: one is there after all (or nothing could be read, or the form is gone). */
  const noneThere = async () => {
    const open = [...doubted.current]
    const last = open.at(-1)
    if (last === undefined) return true
    about(last)
    let none = false
    await look((seen) => {
      show?.(seen)
      const there = open.find((one) => judge(one, seen) !== 'not')
      if (there === undefined) none = true
      else about(there)
      return there?.trace ?? 'not'
    })
    return none
  }

  const send = async <T,>({ task, done, row, before, id = '', params: words = {}, describe = adminError, unknown }: OneTimeSend<T, S>) => {
    if (busy || sending.current) return
    sending.current = true
    setCame(false)
    const earlier = left ? subject.current : null
    if (earlier !== null && earlier.trace !== 'not') settle(earlier)
    const mine: Doubt<S> = {
      row, before: before && new Set([...before, ...reported.current]), id, params: words, trace: 'not',
    }
    let waited = false
    let held = false
    try {
      const sent = await write.send(
        // After a code was asked for, this runs again: the look is always the last thing before the request.
        guarded(async (listener) => {
          doubted.current.delete(mine) // asked for a code when it was late: that one was not carried out
          if (!(await noneThere())) {
            held = true
            setLeft(true)
            throw new SupersededError() // nothing is sent and nothing failed: the notice says why
          }
          return task(listener)
        }),
        {
          done: (answer) => {
            doubted.current.delete(mine)
            forget()
            setLeft(false)
            setCame(waited && answer !== null) // null: the answer carried nothing (`useApproval`)
            done(answer)
          },
          unknown: () => {
            waited = true
            if (guard) doubted.current.add(mine)
            about(mine)
            unknown?.()
            void lookAgain()
          },
          describe,
        },
      )
      if (sent === 'unknown') setLeft(true)
      if (held || (sent !== 'refused' && sent !== 'stale')) return
      // Not carried out, perhaps after it was late: the notice is again about the one before it.
      doubted.current.delete(mine)
      if (earlier === null) forget()
      else {
        about(earlier)
        // While the refused one was late the list was read again, and the earlier one may be in it by now.
        if (waited && sent === 'refused' && earlier.trace === 'not') void lookAgain()
        else say(earlier.trace)
      }
    } finally {
      sending.current = false
    }
  }

  return {
    busy,
    error: write.error,
    clear: write.clear,
    lost: write.unknown ? write.lost : left,
    verdict: told ? verdict : null,
    params,
    came,
    lookAgain: () => {
      void lookAgain()
    },
    send,
    withdraw,
  }
}

export type OneTimeWrite = Pick<ReturnType<typeof useOneTimeWrite>, 'lost' | 'verdict' | 'came' | 'lookAgain'>
