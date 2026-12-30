import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { CheckedWrite } from '../hooks/useCheckedWrite'
import type { CatalogueKey } from '../i18n/en'
import { useT } from '../i18n/I18n'
import { Notice } from './forms'
import { Button } from './ui/button'
import { UnknownNotice } from './UnknownNotice'

/** A catalogue key, or a text of the caller's own (the admin area's, which is not in the catalogue). */
type Words = CatalogueKey | ((params: Record<string, string>) => string)

export interface WriteTexts {
  /** The state was read, and does not show the change: while an answer can still come, and when none can. */
  late: Words
  lost: Words
  /** The state could not be read either. */
  unread: Words
}

const GENERAL: WriteTexts = { late: 'unknown.write.late', lost: 'unknown.write.lost', unread: 'unknown.write.unread' }

/**
 * What a card says when the answer to a change is late or lost (`useCheckedWrite`): what was read, and what
 * to do. `texts` for a call that needs its own words, `again` for what another try would do. When the change
 * turns out to have gone through, `children` (the card's own note) says so, or a general one.
 */
export function WriteUnknown({
  write,
  texts,
  params,
  again,
  check: checkKey = 'unknown.check',
  children,
}: {
  write: CheckedWrite
  texts?: Partial<WriteTexts>
  params?: Record<string, string>
  /** Said once a new try is possible. */
  again?: CatalogueKey
  /** The words on the button that looks again, where the card has a "Check again" of its own. */
  check?: CatalogueKey
  children?: ReactNode
}) {
  const t = useT()
  const { unknown, lost, verdict, wentLate, lookAgain } = write
  const words = { ...GENERAL, ...texts }
  const check = t(checkKey)
  const say = (text: Words) => {
    const filled = { check, ...params }
    return typeof text === 'function' ? text(filled) : t(text, filled)
  }
  const place = useRef<HTMLDivElement>(null)
  const shown = unknown && verdict !== null

  // The notice may hold the focus (`UnknownNotice`), which would be lost with it.
  const was = useRef(shown)
  useLayoutEffect(() => {
    if (was.current && !shown && document.activeElement === document.body) place.current?.focus()
    was.current = shown
  }, [shown])

  return (
    <div ref={place} tabIndex={-1} className="empty:hidden" data-testid="write-outcome">
      {!shown ? (
        (children ?? (wentLate ? <Notice kind="success">{t('unknown.write.went')}</Notice> : null))
      ) : verdict === 'checking' ? (
        <UnknownNotice checking>{[t('unknown.write.checking')]}</UnknownNotice>
      ) : (
        <UnknownNotice
          actions={
            <Button variant="secondary" onClick={lookAgain}>
              {check}
            </Button>
          }
        >
          {[
            say(verdict === 'unread' ? words.unread : lost ? words.lost : words.late),
            ...(again !== undefined && lost && verdict === 'not' ? [t(again)] : []),
          ]}
        </UnknownNotice>
      )}
    </div>
  )
}
