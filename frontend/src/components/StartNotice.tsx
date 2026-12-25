import type { ReactNode } from 'react'
import type { Start } from '../hooks/useStart'
import { useT } from '../i18n/I18n'
import { Link, useRouter } from '../router/Router'
import { Notice } from './forms'
import { Button } from './ui/button'
import { UnknownNotice } from './UnknownNotice'

/**
 * What a form that starts a job says (`useStart`): the answer is late or lost, an earlier press did start,
 * or the server refused. `classId` when the job belongs to a class that is there already. `error` is the
 * form's own way to show a refusal; null when it has none of its own to show. `again`: the words on the button
 * that starts a new one, where what an earlier press did can have changed them; null when that button is gone.
 * On the page of the class itself there is no link to it: the page would lose what is typed there for nothing.
 */
export function StartNotice({ start, classId, error, again }: { start: Start; classId?: string; error?: ReactNode; again?: string | null }) {
  const t = useT()
  const { path } = useRouter()
  const { button, unknown } = start.asked
  if (start.unknown) return <UnknownNotice>{[t(unknown, { button })]}</UnknownNotice>
  if (start.earlier !== null) {
    const seen = start.earlier.classId ?? classId
    const to = seen === undefined ? '/classes' : `/classes/${seen}`
    const next = again === undefined ? button : again
    return (
      <UnknownNotice
        actions={
          path === to ? null : (
            <Button asChild variant="secondary">
              <Link to={to}>{t(seen === undefined ? 'class.list.title' : 'songs.approval.openClass')}</Link>
            </Button>
          )
        }
      >
        {[t(start.earlier.text), ...(next === null ? [] : [t('unknown.start.more', { button: next })])]}
      </UnknownNotice>
    )
  }
  if (error !== undefined) return error
  return start.error ? <Notice kind="error">{start.error}</Notice> : null
}
