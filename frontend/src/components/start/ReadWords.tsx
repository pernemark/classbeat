import { TriangleAlert, Undo2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../../i18n/I18n'
import type { Field, Listed } from '../../lib/rideListed'
import { choices, readLabel } from './readLabels'
import type { Sketched } from './useSketch'
import type { WordsEdit } from './useWordsEdit'
import { TOUCH, TOUCH_WIDE } from './touch'
import { WARNING } from './warning'

const CHIP =
  `${TOUCH} inline-flex min-h-9 cursor-pointer items-center edge-control rounded-md px-3 text-[0.9375rem] text-text hover:bg-raised focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus`
const READ = `${CHIP} bg-raised font-semibold`
const CHOSEN = `${CHIP} bg-transparent font-medium`

/**
 * Under the box, in words: what was read and, apart from it, what classbeat chose (#1662). A tap on one
 * opens its other values in the same place; a tap on a value changes the words. What the reader does not
 * read is not listed.
 */
export function ReadWords({ sketch, edit, maxMinutes }: { sketch: Sketched | null; edit: WordsEdit; maxMinutes: number | null }) {
  const t = useT()
  const [open, setOpen] = useState<Field | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const back = useRef<Field | null>(null)
  const item =
    sketch === null || open === null
      ? undefined
      : (sketch.read.find((i) => i.field === open) ?? sketch.assumed.find((i) => i.field === open))
  const assumed = item !== undefined && sketch?.assumed.includes(item) === true
  // Focus follows: into the values when they open, back to the word's own button when they close.
  useEffect(() => {
    if (open !== null) root.current?.querySelector<HTMLElement>('[data-choice]')?.focus()
    else if (back.current !== null) {
      root.current?.querySelector<HTMLElement>(`[data-field="${back.current}"]`)?.focus()
      back.current = null
    }
  }, [open])
  // The button that was tapped may be gone with the old words: focus goes to the word's own, else here.
  const { written } = edit
  useEffect(() => {
    if (written === null || (document.activeElement !== null && document.activeElement !== document.body)) return
    ;(root.current?.querySelector<HTMLElement>(`[data-field="${written.field}"]`) ?? root.current)?.focus({ preventScroll: true })
  }, [written])
  const close = () => {
    back.current = open
    setOpen(null)
  }

  const chips = (items: Listed[], style: string) =>
    items.map((entry) => {
      const label = readLabel(t, entry)
      return (
        <li key={entry.field}>
          <button
            type="button"
            data-field={entry.field}
            aria-label={t('start.read.change', { value: label })}
            onClick={() => {
              setOpen(entry.field)
            }}
            className={style}
          >
            {label}
          </button>
        </li>
      )
    })

  return (
    <div ref={root} tabIndex={-1} className="flex min-h-9 flex-col gap-2" data-testid="read-words">
      {sketch === null ? (
        <p className="m-0 text-[0.9375rem] text-muted">{t('start.read.hint')}</p>
      ) : item !== undefined ? (
        <div
          role="group"
          data-screen-only=""
          aria-label={t('start.read.to', { value: readLabel(t, item) })}
          className="flex flex-wrap items-center gap-x-1.5 gap-y-2"
          onKeyDown={(e) => {
            if (e.key === 'Escape') close()
          }}
        >
          <span className="text-[0.875rem] text-muted">{t('start.read.to', { value: readLabel(t, item) })}</span>
          {choices(t, item, assumed, maxMinutes).map((choice) => (
            <button
              key={String(choice.value)}
              type="button"
              data-choice=""
              className={READ}
              onClick={() => {
                edit.correct(item.field, choice.value)
                close()
              }}
            >
              {choice.label}
            </button>
          ))}
          <button type="button" aria-label={t('common.cancel')} className={`${CHOSEN} ${TOUCH_WIDE} min-w-9 justify-center`} onClick={close}>
            <X aria-hidden="true" size={14} />
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {sketch.read.length > 0 ? (
            <ul className="contents list-none" aria-label={t('start.read.label')}>
              <li aria-hidden="true" className="text-[0.875rem] text-muted">
                {t('start.read.label')}
              </li>
              {chips(sketch.read, READ)}
            </ul>
          ) : null}
          {sketch.assumed.length > 0 ? (
            <ul className="contents list-none" aria-label={t('start.read.chose')}>
              <li aria-hidden="true" className="text-[0.875rem] text-muted not-first:ml-2">
                {t('start.read.chose')}
              </li>
              {chips(sketch.assumed, CHOSEN)}
            </ul>
          ) : null}
        </div>
      )}
      {/* The live region stands empty from the start, so that what it is given is read; Undo is beside it. */}
      <div className={edit.undo === null && !edit.failed ? 'contents' : 'flex flex-wrap items-center gap-2'}>
        <p className={edit.undo === null && edit.failed ? WARNING : 'm-0 text-[0.875rem] text-muted empty:sr-only'} role="status" data-testid="words-said">
          {edit.undo !== null ? (
            t('start.read.changed')
          ) : edit.failed ? (
            <>
              <TriangleAlert aria-hidden="true" size={18} className="shrink-0" />
              <span className="min-w-0">{t('start.read.failed')}</span>
            </>
          ) : (
            ''
          )}
        </p>
        {edit.undo !== null ? (
          <button type="button" data-screen-only="" onClick={edit.undo} className={`${CHOSEN} gap-1.5`}>
            <Undo2 aria-hidden="true" size={14} />
            {t('start.read.undo')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
