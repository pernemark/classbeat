import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../api/messages'
import { OutcomeUnknownError, SupersededError, type Listener } from '../api/deadline'
import { useAction } from '../components/forms'
import { splitPath } from '../router/paths'

export interface WriteOptions {
  /**
   * The server makes a second send harmless, so the button works again while the outcome is unknown and a
   * new send replaces the old one: at once, or (`'lost'`) only when no answer can come any more, so that a
   * change is not sent again while the first may still be at work. Without it nothing more is sent until the
   * answer comes.
   */
  repeat?: boolean | 'lost'
  /** Which failures say nothing about whether the write happened. */
  isUnknown?: (error: unknown) => boolean
  /**
   * A press has to wait before its request goes out, at last for the session read before every write
   * (`Listener.still`). It is not sent any more when a newer one took its place meanwhile, or (`'left'`) when its
   * page was left. A part of the page that is gone (a dialog that closes at the press, a panel the page no longer
   * shows) keeps nothing back, unless it says so (`'closed'`). Without this every press is sent.
   */
  holdBack?: 'left' | 'closed'
}

export interface SendOptions<T> {
  /** The write went through, and nothing took its place meanwhile. The form stays busy until this is done. */
  done?: (answer: T) => void | Promise<void>
  /**
   * It settled after a newer send replaced it or the page was left: `answer` is null when it was lost.
   * Never touch the form here; only something the whole app shares (the session) may need to know.
   */
  stale?: (settled: { answer: T } | null) => void
  /** Once per send, as soon as it is late, lost or refused: what it carried (a captcha token) is spent. */
  spent?: () => void
  /** The outcome became unknown: once when the answer is late, and again if it is then lost. */
  unknown?: () => void
  /** The text of a refusal; `doubt`: an earlier send of this form may have gone through. Null says nothing. */
  describe?: (error: unknown, doubt: boolean) => string | null
}

/**
 * Ends a replaced send: throws when a newer one took its place or the page was left. A task that waits for
 * something and then sends, or shows what it found, calls this in between.
 */
export type Turn = () => void

/** `shut`: another send is open, nothing was sent. */
export type Sent = 'done' | 'refused' | 'unknown' | 'stale' | 'shut'

type State = 'idle' | 'waiting' | 'late' | 'lost'

/** The page in the address, whatever its language. */
const pageNow = () => splitPath(window.location.pathname).path

const isLost = (error: unknown) => error instanceof OutcomeUnknownError

/**
 * `useAction` for a write the server may have carried out although its answer is late or lost
 * (`RequestOptions.listener`). It is never given up: the deadline ends the waiting, `unknown` says so,
 * and an answer that still comes is used unless a newer send or another page has taken over. The page
 * says what may have happened (`UnknownNotice`); what is safe to do next is the caller's to know.
 */
export function useWrite({ repeat = false, isUnknown = isLost, holdBack }: WriteOptions = {}) {
  const action = useAction()
  const { run } = action
  const [state, setState] = useState<State>('idle')
  const shut = useRef(false)
  const attempt = useRef(0)
  const mounted = useRef(true)
  /** The page that was in the address when this part went away. */
  const goneTo = useRef('')
  /** The outcome of the last send is unknown now; and whether that was ever so when another was sent. */
  const unsettled = useRef(false)
  const doubt = useRef(false)
  const unknown = state === 'late' || state === 'lost'
  const lostBy = useRef(isUnknown)
  useEffect(() => {
    lostBy.current = isUnknown
  })

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      goneTo.current = pageNow()
    }
  }, [])

  const send = useCallback(
    async <T,>(task: (listener: Listener, turn: Turn) => Promise<T>, options: SendOptions<T> = {}): Promise<Sent> => {
      if (shut.current || !mounted.current) return 'shut'
      shut.current = true
      if (unsettled.current) doubt.current = true
      unsettled.current = false
      const mine = ++attempt.current
      const current = () => mine === attempt.current && mounted.current
      const page = pageNow()
      const left = () => !mounted.current && (goneTo.current !== page || pageNow() !== page)
      const turn = () => {
        if (!current()) throw new SupersededError()
      }
      const still = () => {
        if (holdBack === 'closed' || mine !== attempt.current || left()) turn()
      }
      let told = false
      const spend = () => {
        if (!told) options.spent?.()
        told = true
      }
      const doubtIt = (how: 'late' | 'lost') => {
        unsettled.current = true
        if (repeat === true || (repeat === 'lost' && how === 'lost')) shut.current = false
        setState(how)
        spend()
        options.unknown?.()
      }
      const settled = () => {
        unsettled.current = false
        shut.current = true
        setState('waiting')
      }
      const release = () => {
        shut.current = false
        setState('idle')
      }
      setState('waiting')
      let result: Sent = 'stale'
      await run(
        async () => {
          let answer: T
          try {
            const listener: Listener = (late) => {
              if (!current()) return
              if (late) doubtIt('late')
              else settled()
            }
            if (holdBack !== undefined) listener.still = still
            answer = await task(listener, turn)
          } catch (error) {
            const lost = lostBy.current(error)
            if (!current()) {
              if (lost) options.stale?.(null)
              return
            }
            if (lost) {
              result = 'unknown'
              doubtIt('lost')
              return
            }
            unsettled.current = false
            release()
            if (error instanceof SupersededError) return
            result = 'refused'
            spend()
            throw error
          }
          if (!current()) {
            options.stale?.({ answer })
            return
          }
          result = 'done'
          settled()
          try {
            await options.done?.(answer)
          } finally {
            if (current()) release()
          }
        },
        (error) => (options.describe ? (options.describe(error, doubt.current) ?? '') : errorMessage(error)),
      )
      return result
    },
    [run, repeat, holdBack],
  )

  /** The page found out by itself what became of the write: it is over, and an answer that still comes is stale. */
  const settle = useCallback(() => {
    attempt.current += 1
    shut.current = false
    unsettled.current = false
    setState('idle')
    void run(() => Promise.resolve()) // the open one no longer keeps the form busy
  }, [run])

  const repeatable = repeat === true || (repeat === 'lost' && state === 'lost')
  return {
    ...action,
    /** A form that may be sent again is not busy while the outcome of the last send is unknown. */
    busy: unknown ? !repeatable : action.busy || state === 'waiting',
    /** Something was sent and has not been answered. */
    open: state !== 'idle',
    unknown,
    /** No answer can come any more. */
    lost: state === 'lost',
    send,
    settle,
  }
}
