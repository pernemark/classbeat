import { useDeletion } from '../../auth/useDeletion'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'
import { Button } from '../ui/button'
import { UnknownNotice } from '../UnknownNotice'

/** An account deletion with no answer: what was found, in the page frame because the user may be signed out. */
export function DeletionNotice() {
  const t = useT()
  const { verdict, lost, waited, error, lookAgain } = useDeletion()
  const check = t('unknown.check')

  if (error && waited) {
    return (
      <div className="mb-4">
        <Notice kind="error">{error}</Notice>
      </div>
    )
  }
  if (verdict === null) return null
  if (verdict === 'checking') return <UnknownNotice checking>{[t('unknown.delete.checking')]}</UnknownNotice>
  if (verdict === 'done') return <UnknownNotice checking>{[t('unknown.delete.done')]}</UnknownNotice>
  if (verdict === 'gone') return <UnknownNotice>{[t('unknown.delete.gone')]}</UnknownNotice>
  const text: CatalogueKey =
    verdict === 'unread' ? 'unknown.delete.unread' : lost ? 'unknown.delete.lost' : 'unknown.delete.late'
  return (
    <UnknownNotice
      actions={
        <Button variant="secondary" onClick={lookAgain}>
          {check}
        </Button>
      }
    >
      {[t(text, { check })]}
    </UnknownNotice>
  )
}
