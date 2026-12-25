import { useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { Listener } from '../api/deadline'
import { useSession } from '../auth/SessionContext'
import { useLook } from './useLook'
import { useWrite, type SendOptions, type Sent, type Turn, type WriteOptions } from './useWrite'

export interface CheckedOptions<S> {
  /** Reads the state the writes change. */
  read: () => Promise<S>
  /** Shows what was read, whatever it says about the write. */
  show?: (seen: S) => void
  /** The server makes a repeat harmless only once the first one is known not to have gone through. */
  sure?: boolean
  /** See `WriteOptions`. */
  holdBack?: WriteOptions['holdBack']
}

export interface CheckedSend<T, S> extends Pick<SendOptions<T>, 'spent' | 'describe'> {
  /** What is sent, for a repeat of the same: the id, the code. */
  about?: string
  /** Whether the state that was read shows that the write went through. */
  went: (seen: S) => boolean
  /**
   * Whether a refusal says that the wanted state is there already. `doubt`: an earlier send of the same had
   * no answer, so it may have been that one.
   */
  already?: (error: unknown, doubt: boolean) => boolean
  /** It went through: by its answer, or (null) by what was read or an `already`. */
  done: (answer: T | null, seen: S | null) => void | Promise<void>
}

/** The row is not there any more (the routes that take an id answer a bare 404). */
export const isGone = (error: unknown) => error instanceof ApiError && error.status === 404 && error.reason === null

/**
 * `useWrite` for a change the page can read again, whose repeat the server makes harmless. With no answer
 * the page reads the state instead of guessing: when that shows the change, it counts as done; else the
 * user is told what was seen (`WriteUnknown`), and may send it again only when no answer can come any more.
 */
export function useCheckedWrite<S>({ read, show, sure = false, holdBack }: CheckedOptions<S>) {
  const write = useWrite({ repeat: 'lost', holdBack })
  const { refresh } = useSession()
  const { verdict, look, forget } = useLook<S, 'not'>(async () => {
    try {
      return await read()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) void refresh() // signed out meanwhile
      throw error
    }
  })
  const find = useRef<() => void>(() => undefined)
  const turn = useRef(0)
  const doubted = useRef(new Set<string>())
  /** The last one had no answer in time and went through after all: the notice says so instead of vanishing. */
  const [wentLate, setWentLate] = useState(false)
  const busy = write.busy || verdict === 'checking' || (sure && write.lost && verdict !== 'not')

  const send = async <T,>(
    task: (listener: Listener, turn: Turn) => Promise<T>,
    { about = '', went, already, done, spent, describe }: CheckedSend<T, S>,
  ): Promise<Sent> => {
    if (busy) return 'shut'
    let mine = 0
    let waited = false
    const finish = (answer: T | null, seen: S | null) => {
      forget()
      doubted.current.delete(about)
      setWentLate(waited)
      return done(answer, seen)
    }
    const sent = await write.send(
      async (listener, still): Promise<T | null> => {
        mine = ++turn.current
        forget()
        setWentLate(false)
        try {
          return await task(listener, still)
        } catch (error) {
          if (already?.(error, doubted.current.has(about)) !== true) throw error
          return null
        }
      },
      {
        done: (answer) => finish(answer, null),
        unknown: () => {
          waited = true
          doubted.current.add(about)
          find.current = () => {
            void look((seen) => {
              show?.(seen)
              if (!went(seen)) return 'not'
              write.settle()
              void finish(null, seen)
              return null
            })
          }
          find.current()
        },
        spent,
        describe,
      },
    )
    if (mine === turn.current && (sent === 'refused' || sent === 'stale')) forget()
    return sent
  }

  return {
    busy,
    /** Not answered yet, or not known: nothing that this write changes may be asked for meanwhile. */
    open: write.open,
    error: write.error,
    clear: write.clear,
    unknown: write.unknown,
    lost: write.lost,
    verdict: write.unknown ? verdict : null,
    wentLate,
    lookAgain: () => {
      find.current()
    },
    /** It no longer matters: the same was done in another way. */
    drop: () => {
      forget()
      write.settle()
    },
    send,
  }
}

export type CheckedWrite = Pick<
  ReturnType<typeof useCheckedWrite>,
  'unknown' | 'lost' | 'verdict' | 'wentLate' | 'lookAgain'
>
