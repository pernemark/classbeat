import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listPending, type PendingMessage } from '../../api/pendingMessages'
import { failureOf, type ReadFailure } from '../../lib/readState'

/** What `useSendMessage` tells of a message, by its id. */
export interface SendNews {
  sending: (id: string) => void
  /** The server has a message now: this one, or another that waits already. */
  stored: () => void
  /** The server answered that it did not store it. */
  refused: () => void
  /** No answer, or one that does not say: it may be stored. */
  lost: (id: string) => void
}

/** A message on its way (`since` null), or one whose outcome is not known, with the number of the last read before that. */
interface Send {
  id: string
  since: number | null
  /** A read since then worked and did not have it. */
  missed: boolean
  /** The unsure send that was open when this one started: a refusal of this one does not settle it. */
  before: Send | null
}

export interface StoredMessages {
  /** What the last read that worked brought; kept while and after another fails. */
  messages: PendingMessage[] | null
  /** Why the newest read failed (null when it worked), and whether another is open. */
  failure: ReadFailure | null
  reading: boolean
  /** `messages` is from a read that started after the last send was answered. `failure` may say that a newer one failed. */
  known: boolean
  sending: boolean
  /** A send got no answer: `unsure` until a read since then has worked, `notFound` when that did not have it. */
  lost: 'unsure' | 'notFound' | null
  refresh: () => void
  /** The user goes on without the lost message. */
  goOn: () => void
  news: SendNews
}

/**
 * The class's stored chat messages (ADR 0038 section 8). Read when the page mounts, whenever
 * `version` changes (the page reloaded the class) and on `refresh()`, so a reopened tab finds the
 * message that was still pending.
 *
 * What the instructor said last counts from the press of Send. Reads are numbered as they start, and an
 * answer counts only when its read started after the send was answered, so the order in which answers
 * arrive does not matter. A send with no answer may be stored. A read that has it settles that. One that has
 * not is no proof: the server may still store it after the read. So only the user settles it then, by sending
 * it again or going on without it (`goOn`). If it turns up later it counts as any pending message.
 *
 * `enabled` is an allowlist: nothing is read unless the caller knows `composer_flow` is on (the API
 * answers 409 `feature_off` otherwise, and the browser logs that as a console error). A caller whose
 * flag is still loading or unknown passes `false`.
 */
export function usePendingMessages(classId: string, version: unknown, enabled: boolean): StoredMessages {
  const [answer, setAnswer] = useState<{ messages: PendingMessage[]; read: number } | null>(null)
  const [failure, setFailure] = useState<ReadFailure | null>(null)
  const [reading, setReading] = useState(false)
  const [round, setRound] = useState(0)
  const [send, setSend] = useState<Send | null>(null)
  /** Answers of reads up to this number are from before the last send was answered. */
  const [needed, setNeeded] = useState(0)
  const reads = useRef(0)

  const refresh = useCallback(() => {
    setReading(true)
    setRound((n) => n + 1)
  }, [])
  const goOn = useCallback(() => {
    setSend((was) => (was !== null && was.missed ? null : was))
  }, [])
  const news = useMemo<SendNews>(() => {
    const settle = (next: Send | null) => {
      setNeeded(reads.current)
      setSend(next)
      refresh()
    }
    return {
      sending: (id) => {
        setSend((was) => ({ id, since: null, missed: false, before: was !== null && was.since === null ? was.before : was }))
      },
      stored: () => {
        settle(null)
      },
      refused: () => {
        setSend((was) => was?.before ?? null)
      },
      lost: (id) => {
        settle({ id, since: reads.current, missed: false, before: null })
      },
    }
  }, [refresh])

  useEffect(() => {
    if (!enabled) return
    const abort = new AbortController()
    const number = ++reads.current
    listPending(classId, abort.signal).then(
      (found) => {
        if (abort.signal.aborted) return
        setAnswer({ messages: found, read: number })
        setFailure(null)
        setReading(false)
        setSend((was) => {
          if (was === null || was.since === null || number <= was.since) return was
          return found.some((m) => m.messageId === was.id) ? null : { ...was, missed: true }
        })
      },
      (error: unknown) => {
        if (abort.signal.aborted) return
        setFailure(failureOf(error))
        setReading(false)
      },
    )
    return () => {
      abort.abort()
    }
  }, [classId, version, round, enabled])
  return {
    messages: answer?.messages ?? null,
    failure,
    reading,
    known: answer !== null && answer.read > needed,
    sending: send !== null && send.since === null,
    lost: send === null || send.since === null ? null : send.missed ? 'notFound' : 'unsure',
    refresh,
    goOn,
    news,
  }
}
