import { useRef, useState } from 'react'
import { storePending } from '../../api/pendingMessages'
import { storeReasonText } from '../../api/pendingReasons'
import { t } from '../../i18n/t'
import { useAction } from '../../components/forms'
import { ApiError } from '../../api/client'
import type { SendNews } from './usePendingMessages'

export const MAX_MESSAGE_CHARS = 2000

/** Characters the way the backend counts them (code points, not UTF-16 units). */
const length = (value: string): number => Array.from(value).length

/**
 * Sends one chat message of the composer page (ADR 0038 section 8): it is stored as `pending`
 * under a message id made once per text, so a repeated click or a retry after a lost answer stores
 * the same message; the page's driver then submits it when the class has no running job. `news` hears
 * of every send (`usePendingMessages`): from its start nothing older may be approved.
 */
export function useSendMessage(classId: string, news: SendNews) {
  const action = useAction()
  const [problem, setProblem] = useState<string | null>(null)
  const attempt = useRef<{ text: string; id: string } | null>(null)
  const lost = useRef<{ text: string; id: string } | null>(null)
  /** The last message that was stored, so the box that still shows it can be emptied. */
  const [sent, setSent] = useState<{ text: string; id: string } | null>(null)

  const send = async (raw: string): Promise<boolean> => {
    const text = raw.trim()
    let invalid: string | null = null
    if (text === '') invalid = t('class.chat.writeSomething')
    else if (length(text) > MAX_MESSAGE_CHARS) {
      invalid = t('class.chat.tooLong', { max: MAX_MESSAGE_CHARS, count: length(text) })
    }
    setProblem(invalid)
    if (invalid !== null) return false
    if (attempt.current?.text !== text) attempt.current = { text, id: crypto.randomUUID() }
    const id = attempt.current.id
    news.sending(id)
    const stored = await action.run(
      () => storePending(classId, id, text),
      (error) => {
        // Only an answer that refused it says it was not stored; one is pending already on `message_pending`.
        // The server's 503 `busy` is such an answer too: it stored nothing (`classes/pending.py`).
        const refused =
          error instanceof ApiError && ((error.status < 500 && error.status !== 408) || error.reason === 'busy')
        if (!refused) {
          lost.current = { text, id }
          news.lost(id)
        } else if (error.reason === 'message_pending') news.stored()
        else news.refused()
        return storeReasonText(error)
      },
    )
    if (stored === undefined) return false
    attempt.current = null
    setSent({ text, id })
    news.stored()
    return true
  }
  /** The user's own "Send it again": the message that got no answer, under its id, so it is stored once at most. */
  const sendAgain = () => {
    if (lost.current === null) return
    attempt.current = lost.current
    void send(lost.current.text)
  }
  return { send, sendAgain, sent, busy: action.busy, error: problem ?? action.error }
}
