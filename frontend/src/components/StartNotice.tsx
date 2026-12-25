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
 * form's own way to show a refusal; null when it has none of its own to show.
 */
export function StartNotice({ start, classId, error }: { start: Start; classId?: string; error?: ReactNode }) {
  const t = useT()
  const { locale } = useLocale()
  const { button, unknown } = start.asked
  if (start.unknown) return <UnknownNotice>{[t(unknown, { button })]}</UnknownNotice>
  if (start.other) {
    return (
      <UnknownNotice
        actions={
          <Button asChild variant="secondary">
            {/* Loaded anew: the page may be this one, as it was before that start. */}
            <a href={localize(classId === undefined ? '/classes' : `/classes/${classId}`, locale)}>
              {t(classId === undefined ? 'class.list.title' : 'songs.approval.openClass')}
            </a>
          </Button>
        }
      >
        {[t('unknown.start.other'), t('unknown.start.more', { button })]}
      </UnknownNotice>
    )
  }
  if (error !== undefined) return error
  return start.error ? <Notice kind="error">{start.error}</Notice> : null
}
