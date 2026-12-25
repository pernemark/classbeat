import { useLayoutEffect, useRef } from 'react'
import { Notice } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { UnknownNotice } from '../../components/UnknownNotice'
import { useT } from '../../i18n/I18n'
import { adminText, type AdminTextKey } from './noAnswerTexts'
import type { OneTimeWrite, Trace } from './useOneTimeWrite'

/** Per trace: while the answer can still come, and when none can. */
export type TraceTexts = Record<Exclude<Trace, 'look'>, readonly [AdminTextKey, AdminTextKey]> & {
  look?: readonly [AdminTextKey, AdminTextKey]
}

/** What the page says when the answer with a new code is late or lost (`useOneTimeWrite`). */
export function OneTimeUnknown({ write, texts, params }: { write: OneTimeWrite; texts: TraceTexts; params?: Record<string, string> }) {
  const t = useT()
  const { verdict, lost, came, lookAgain } = write
  const check = t('unknown.check')
  const place = useRef<HTMLDivElement>(null)
  const shown = verdict !== null
  // As in `WriteUnknown`: the notice may hold the focus, which would be lost with it.
  const was = useRef(shown)
  useLayoutEffect(() => {
    if (was.current && !shown && document.activeElement === document.body) place.current?.focus()
    was.current = shown
  }, [shown])

  const said = (): string => {
    if (verdict === 'unread') return t('unknown.write.unread', { check })
    const trace = verdict === null || verdict === 'checking' ? 'not' : verdict
    return adminText((texts[trace] ?? texts.not)[lost ? 1 : 0], { check, ...params })
  }

  return (
    <div ref={place} tabIndex={-1} className="empty:hidden" data-testid="write-outcome">
      {!shown ? (
        came ? (
          <Notice kind="success">{adminText('unknown.admin.came')}</Notice>
        ) : null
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
          {[said()]}
        </UnknownNotice>
      )}
    </div>
  )
}
