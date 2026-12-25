import type { ReactNode } from 'react'
import type { Start } from '../hooks/useStart'
import { useLocale, useT } from '../i18n/I18n'
import { localize } from '../router/paths'
import { Notice } from './forms'
import { Button } from './ui/button'
import { UnknownNotice } from './UnknownNotice'

/**
 * What a form that starts a job says (`useStart`): the answer is late or lost, an earlier press did start,
 * or the server refused. `classId` when the job belongs to a class that is there already. `error` is the
 * form's own way to show a refusal; null when it has none of its own to show. `again`: the words on the button
 * that starts a new one, where what an earlier press did can have changed them; null when that button is gone.
 */
export function StartNotice({ start, classId, error, again }: { start: Start; classId?: string; error?: ReactNode; again?: string | null }) {
  const t = useT()
  const { locale } = useLocale()
  const { button, unknown } = start.asked
  if (start.unknown) return <UnknownNotice>{[t(unknown, { button })]}</UnknownNotice>
  if (start.earlier !== null) {
    const seen = start.earlier.classId ?? classId
    const next = again === undefined ? button : again
    return (
      <UnknownNotice
        actions={
          <Button asChild variant="secondary">
            {/* Loaded anew: the page may be this one, as it was before that start. */}
            <a href={localize(seen === undefined ? '/classes' : `/classes/${seen}`, locale)}>
              {t(seen === undefined ? 'class.list.title' : 'songs.approval.openClass')}
            </a>
          </Button>
        }
      >
        {[t(start.earlier.text), ...(next === null ? [] : [t('unknown.start.more', { button: next })])]}
      </UnknownNotice>
    )
  }
  if (error !== undefined) return error
  return start.error ? <Notice kind="error">{start.error}</Notice> : null
}
