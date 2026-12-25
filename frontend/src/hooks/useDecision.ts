import { useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { checkAgain, doItAnyway, getOperation, type Operation } from '../api/jobs'
import { t } from '../i18n/t'
import { isDecided, type Decision } from '../lib/operationOutcome'
import type { CatalogueKey } from '../i18n/en'
import { useCheckedWrite } from './useCheckedWrite'

export interface DecisionOptions {
  /** The server answered, or the operation was read after a lost answer. The buttons wait for this. */
  onAnswer: (which: Decision, operation: Operation) => void | Promise<void>
  /**
   * The operation was no longer undecided when the button was pressed, or is gone: look again. `say`: the words
   * for what that found, when it is not `settled`.
   */
  onSettled: (say: (instead: CatalogueKey) => void) => void | Promise<void>
  /** The words for that, and for every other refusal (`running`: the write itself may still be at work). */
  texts: { settled: CatalogueKey; other: CatalogueKey; running?: CatalogueKey }
}

/**
 * The two buttons of an undecided external write (ADR 0005 section 7). Check again only reads at the
 * provider; Do it anyway records the user's word that nothing arrived, so that it may be done again. With no
 * answer the operation is read: a decision is never sent twice without knowing that the first one did not
 * count, because by then the same row may stand for a newer write (`operations/user.py`). For the same reason
 * Do it anyway is not sent any more once its panel is gone: the question is still there for who comes back.
 */
export function useDecision({ onAnswer, onSettled, texts }: DecisionOptions) {
  const asked = useRef('')
  const presses = useRef(0)
  const [gone, setGone] = useState<CatalogueKey | null>(null)
  const write = useCheckedWrite<Operation | null>({ read: () => getOperation(asked.current), sure: true })

  const decide = (which: Decision, operation: Operation) => {
    asked.current = operation.id
    const mine = ++presses.current
    setGone(null)
    let found = texts.settled
    const lookAgain = () => onSettled((instead) => { found = instead })
    const describe = (error: unknown): string => {
      if (!(error instanceof ApiError) || error.status !== 409) return t(texts.other)
      return t(error.reason === 'call_may_be_running' && texts.running !== undefined ? texts.running : found)
    }
    void write.send(
      async (listener, turn) => {
        try {
          return await (which === 'check' ? checkAgain(operation.id, listener) : doItAnyway(operation.id, listener))
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            turn() // found by the look meanwhile: the page is past this one
            await lookAgain()
          }
          throw error
        }
      },
      {
        about: operation.id,
        went: (seen) => seen === null || isDecided(seen),
        done: async (answer, seen) => {
          const operationNow = answer ?? seen
          if (operationNow !== null) return onAnswer(which, operationNow)
          await lookAgain()
          if (mine === presses.current) setGone(found)
        },
        describe,
        whileShown: which !== 'check',
      },
    )
  }

  return { write, busy: write.busy, error: write.error ?? (gone === null ? null : t(gone)), decide }
}
