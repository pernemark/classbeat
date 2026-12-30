import { Redo2, Undo2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { EditOp } from '../../api/classEdits'
import { useTyped } from '../../hooks/editor/useTyped'
import { useT } from '../../i18n/I18n'
import { TextInput } from '../newclass/inputs'
import { Button } from '../ui/button'
import { NoticeIcon } from '../NoticeIcon'

interface Props {
  canUndo: boolean
  canRedo: boolean
  hasOverlay: boolean
  totalSec: number
  busy: boolean
  /** The class's length, shown before undo and redo. */
  length: ReactNode
  onUndo: () => void
  onRedo: () => void
  onEdit: (op: EditOp) => void
}

/**
 * The class length with undo and redo beside it (icons on a phone), then the new length and "Clear all
 * edits". What is typed in the new length stays while an answer is awaited (`useTyped`).
 */
export function EditorToolbar({ canUndo, canRedo, busy, length, onUndo, onRedo, ...rest }: Props) {
  const t = useT()
  return (
    <div className="flex flex-col gap-3" data-testid="editor-toolbar">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto sm:mr-4">{length}</div>
        <div className="flex gap-2">
          <Button variant="secondary" className="max-sm:px-0" disabled={!canUndo || busy} onClick={onUndo}>
            <Undo2 aria-hidden="true" className="size-4 max-sm:size-5" />
            <span className="max-sm:sr-only">{t('editor.undo')}</span>
          </Button>
          <Button variant="secondary" className="max-sm:px-0" disabled={!canRedo || busy} onClick={onRedo}>
            <Redo2 aria-hidden="true" className="size-4 max-sm:size-5" />
            <span className="max-sm:sr-only">{t('editor.redo')}</span>
          </Button>
        </div>
      </div>
      <LengthAndClear busy={busy} {...rest} />
    </div>
  )
}

function LengthAndClear({ hasOverlay, totalSec, busy, onEdit }: Pick<Props, 'hasOverlay' | 'totalSec' | 'busy' | 'onEdit'>) {
  const t = useT()
  const length = useTyped(String(Math.round(totalSec / 60)))
  const minutes = length.text
  const wanted = Math.round(Number(minutes) * 60)
  const valid = minutes !== '' && Number.isFinite(wanted) && wanted >= 60 && wanted <= 4 * 3600 && wanted !== totalSec
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <TextInput
        label={t('editor.duration.label')}
        hint={t('editor.duration.hint')}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={minutes}
        onChange={(event) => {
          length.type(event.target.value)
        }}
        className="w-28"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={!valid || busy} onClick={() => { length.sent(); onEdit({ op: 'duration', total_sec: wanted }) }}>
          {t('editor.duration.set')}
        </Button>
        {confirming ? null : (
          <Button variant="ghost" disabled={!hasOverlay || busy} onClick={() => { setConfirming(true) }}>
            {t('editor.clear.all')}
          </Button>
        )}
      </div>
      {confirming ? (
        <div className="notice notice--flush flex flex-wrap items-center gap-2" data-kind="warning" role="alertdialog" aria-label={t('editor.clear.confirmLabel')} data-testid="clear-confirm">
          <NoticeIcon kind="warning" />
          <p className="m-0 text-[0.9375rem] text-text">{t('editor.clear.confirm')}</p>
          <Button
            variant="danger"
            onClick={() => {
              setConfirming(false)
              onEdit({ op: 'clear_all' })
            }}
          >
            {t('editor.clear.yes')}
          </Button>
          <Button variant="ghost" onClick={() => { setConfirming(false) }}>
            {t('common.cancel')}
          </Button>
        </div>
      ) : null}
    </>
  )
}
