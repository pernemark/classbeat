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
  /** A send got no answer, and no check has settled whether it was stored. */
  unsure: boolean
  refresh: () => void
  /** The user's "Try again": also settles an unsure send that is not among the messages. */
  check: () => void
  news: SendNews
}

/**
 * The class's stored chat messages (ADR 0038 section 8). Read when the page mounts, whenever
 * `version` changes (the page reloaded the class) and on `refresh()`, so a reopened tab finds the
 * message that was still pending.
 *
 * What the instructor said last counts from the press of Send. Reads are numbered as they start, and an
 * answer counts only when its read started after the send was answered, so the order in which answers
 * arrive does not matter. A send with no answer may be stored: it stays `unsure` until a read has it, or a
 * read the user asked for has not.
 *
 * `enabled` is an allowlist: nothing is read unless the caller knows `composer_flow` is on (the API
 * answers 409 `feature_off` otherwise, and the browser logs that as a console error). A caller whose
 * flag is still loading or unknown passes `false`.
 */
export function usePendingMessages(classId: string, version: unknown, enabled: boolean): StoredMessages {
  const [answer, setAnswer] = useState<{ messages: PendingMessage[]; read: number } | null>(null)
  const [failure, setFailure] = useState<ReadFailure | null>(null)
  const [reading, setReading] = useState(false)
  const [round, setRound] = useState({ n: 0, byUser: false })
  const [send, setSend] = useState<Send | null>(null)
  /** Answers of reads up to this number are from before the last send was answered. */
  const [needed, setNeeded] = useState(0)
  const reads = useRef(0)

  const read = useCallback((byUser: boolean) => {
    setReading(true)
    setRound((was) => ({ n: was.n + 1, byUser }))
  }, [])
  const refresh = useCallback(() => {
    read(false)
  }, [read])
  const check = useCallback(() => {
    read(true)
  }, [read])
  const news = useMemo<SendNews>(() => {
    const settle = (next: Send | null) => {
      setNeeded(reads.current)
      setSend(next)
      refresh()
    }
    return {
      sending: (id) => {
        setSend((was) => ({ id, since: null, before: was !== null && was.since === null ? was.before : was }))
      },
      stored: () => {
        settle(null)
      },
      refused: () => {
        setSend((was) => was?.before ?? null)
      },
      lost: (id) => {
        settle({ id, since: reads.current, before: null })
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
          const settled = was !== null && was.since !== null && number > was.since && (round.byUser || found.some((m) => m.messageId === was.id))
          return settled ? null : was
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
    unsure: send !== null && send.since !== null,
    refresh,
    check,
    news,
  }
}
