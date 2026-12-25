import { useCallback, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { NoAnswerError, type Listener } from '../api/deadline'
import { errorMessage } from '../api/messages'
import type { CatalogueKey } from '../i18n/en'
import { t } from '../i18n/t'
import { actionKey, dropActionKey } from '../lib/submittedInput'
import { useWrite, type Sent } from './useWrite'

export interface StartOptions<T, I> {
  /** What is started, and for what (`actionKey`). Never what the user typed or chose: see below. */
  scope: string
  /** The words on the button that sends it, for the notice. */
  button: string
  /** Read or stopped first. A repeat with the same `about` gets the same answer, so that it sends the same. */
  prepare?: (listener: Listener) => Promise<I>
  /** With `prepare`: what the user chose. */
  about?: string
  task: (key: string, listener: Listener, prepared: I) => Promise<T>
  /** It started, now or by an earlier press: go there. */
  done: (answer: T) => void | Promise<void>
  /** The text of the server's refusal; null says nothing. */
  describe: (error: unknown) => string | null
  /** What a lost one may have done, when the general text does not say enough. */
  unknown?: CatalogueKey
}

const isMismatch = (error: unknown) => error instanceof ApiError && error.reason === 'idempotency_mismatch'
/** A read before the start failed: the server has not refused anything. */
const isUnsent = (error: unknown) => error instanceof NoAnswerError || error instanceof TypeError

/**
 * `useWrite` for a call that starts a job. The server starts one job per key and answers every repeat of it
 * with that job (`jobs/user.py create`), so the button works again as soon as an answer is late, and the
 * key is kept until the start is known to have gone through.
 *
 * The key does not depend on what the user chose. A press with other choices after a lost one is then
 * refused (`idempotency_mismatch`) when the first did start, instead of starting a second job: the user is
 * told so (`other`), and only the press after that, which knows, starts another.
 */
export function useStart() {
  const write = useWrite({ repeat: true })
  const { send } = write
  const [asked, setAsked] = useState<{ button: string; unknown: CatalogueKey }>({ button: '', unknown: 'unknown.start' })
  const [other, setOther] = useState(false)
  const prepared = useRef<{ of: string; value: unknown } | null>(null)

  const start = useCallback(
    <T, I = undefined>(options: StartOptions<T, I>): Promise<Sent> => {
      const { scope, button, prepare, about = '', task, done, describe, unknown = 'unknown.start' } = options
      return send(
        async (listener) => {
          setOther(false)
          setAsked({ button, unknown })
          const of = `${scope} ${about}`
          const ready = prepared.current?.of === of ? prepared.current : { of, value: await prepare?.(listener) }
          prepared.current = ready
          return task(actionKey(scope), listener, ready.value as I)
        },
        {
          done: (answer) => {
            prepared.current = null
            dropActionKey(scope)
            return done(answer)
          },
          describe: (error, doubt) => {
            prepared.current = null
            if (isMismatch(error)) {
              dropActionKey(scope)
              setOther(true)
              return null
            }
            if (isUnsent(error)) return doubt ? t(unknown, { button }) : errorMessage(error)
            return describe(error)
          },
        },
      )
    },
    [send],
  )

  return {
    busy: write.busy,
    /** The answer is still coming, or late: what this one changes is not to be asked for meanwhile. */
    pending: write.open && !write.lost,
    error: write.error,
    upgrade: write.upgrade,
    clear: write.clear,
    unknown: write.unknown,
    /** An earlier press did start, with other choices than the last one. */
    other,
    asked,
    start,
  }
}

export type Start = ReturnType<typeof useStart>
