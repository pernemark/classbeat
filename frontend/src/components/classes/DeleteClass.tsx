import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import { classReasonText, isStale } from '../../api/classMessages'
import type { ClassSummary, Deleted } from '../../api/classes'
import { classIsThere, deleteClass } from '../../api/classWrites'
import { isGone, useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'
import { WriteUnknown, type WriteTexts } from '../WriteUnknown'
import { Button } from '../ui/button'
import { Card } from '../ui/card'

const TEXTS: Partial<WriteTexts> = { late: 'class.delete.late', lost: 'class.delete.lost' }

/** Whether a newer press took over or the card is gone. */
function isOver(turn: () => void): boolean {
  try {
    turn()
    return false
  } catch {
    return true
  }
}

/**
 * Delete class (ADR 0007 section 11) with its warning: the class, its versions and its
 * conversation go from classbeat; the workouts classbeat saved to MOWL stay there. While a save
 * may still land (`call_may_be_running`) it waits; with an undecided write (`uncertain_write`) it
 * asks once more, because the record of that write goes with the class. The header's ··· menu opens
 * it (`open`); Keep it closes it again.
 */
export function DeleteClass({
  summary,
  open,
  onClose,
  onDeleted,
  onReload,
}: {
  summary: ClassSummary
  open: boolean
  onClose: () => void
  onDeleted: (deleted: Deleted) => void
  onReload: () => void
}) {
  const t = useT()
  const [uncertain, setUncertain] = useState(false)
  const action = useCheckedWrite<boolean>({ read: () => classIsThere(summary.id) })
  const card = useRef<HTMLDivElement>(null)
  // Opened from the header's menu, the card is under the Save card: on a phone it is off screen.
  // Bring it into view and move focus to it (a labelled region) so the warning is read first.
  useEffect(() => {
    if (!open) return
    card.current?.scrollIntoView({ block: 'start' })
    card.current?.focus()
  }, [open])

  const run = (confirmUncertain: boolean) => {
    void action.send(
      async (listener, turn) => {
        try {
          const deleted = await deleteClass(summary.id, confirmUncertain, listener)
          // The card was closed, or the page saw that the class is gone: the answer still says what stays in MOWL.
          if (isOver(turn)) onDeleted(deleted)
          return deleted
        } catch (error) {
          if (isOver(turn)) onReload()
          throw error
        }
      },
      {
        went: (there) => !there,
        // A repeat after a delete that went through finds no class.
        already: (error, doubt) => doubt && isGone(error),
        done: (deleted) => {
          onDeleted(deleted ?? { mowlWorkoutsKept: summary.saved.count, playerRemovalJobId: null, playerUnread: summary.player !== null })
        },
        describe: (error) => {
          if (error instanceof ApiError && error.reason === 'uncertain_write') {
            setUncertain(true)
            return t('class.delete.uncertain')
          }
          if (isStale(error)) onReload()
          return classReasonText(error)
        },
      },
    )
  }

  if (!open) return null
  const kept = summary.saved.count
  return (
    <Card ref={card} tabIndex={-1} className="flex scroll-mt-4 flex-col gap-3" role="region" aria-labelledby="delete-title">
      <h2 id="delete-title" className="m-0 font-display text-xl font-bold">
        {t('class.delete.title')}
      </h2>
      <Notice kind="warning">
        {t('class.delete.warning')}{' '}
        {kept > 0 ? t('class.delete.kept', { count: kept }) : t('class.delete.keptNone')}
      </Notice>
      {summary.player !== null ? <Notice>{t('class.delete.player')}</Notice> : null}
      {summary.swedebeatWritten ? <Notice kind="warning">{t('class.delete.swedebeat')}</Notice> : null}
      <WriteUnknown write={action} texts={TEXTS} />
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="danger"
          disabled={action.busy}
          onClick={() => {
            run(uncertain)
          }}
        >
          {uncertain ? t('class.delete.anyway') : t('class.delete.confirm')}
        </Button>
        <Button
          variant="secondary"
          disabled={action.busy}
          onClick={() => {
            onClose()
            setUncertain(false)
            action.clear()
          }}
        >
          {t('class.delete.keep')}
        </Button>
      </div>
    </Card>
  )
}
