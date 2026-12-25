import type { ReactNode } from 'react'
import type { Refusal } from '../../api/songMessages'
import { useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { StartNotice } from '../StartNotice'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import type { useNewPick } from './useNewPick'

export function FinalActions({
  refusal,
  classId,
  pick,
  reload,
}: {
  refusal: Refusal
  /** Null in the class workspace, which is already the class. */
  classId: string | null
  pick: ReturnType<typeof useNewPick> | null
  reload: () => void
}) {
  const t = useT()
  return (
    <div className="flex flex-wrap gap-3">
      {refusal.newSongs === true && pick !== null ? <PickAgain pick={pick} /> : null}
      <Button variant="secondary" onClick={reload}>
        {t('songs.approval.reload')}
      </Button>
      {classId !== null ? (
        <Button asChild variant="ghost">
          <Link to={`/classes/${classId}`}>{t('songs.approval.openClass')}</Link>
        </Button>
      ) : null}
    </div>
  )
}

export function RefreshButton({ onClick }: { onClick: () => void }) {
  const t = useT()
  return <Button onClick={onClick}>{t('songs.approval.refresh')}</Button>
}

export function PickAgain({ pick }: { pick: ReturnType<typeof useNewPick> }) {
  const t = useT()
  return (
    <Button
      disabled={pick.action.busy}
      onClick={() => {
        pick.start(null, '', t('songs.ended.pickAgain'))
      }}
    >
      {t('songs.ended.pickAgain')}
    </Button>
  )
}

export function Ended({
  title,
  classId,
  children,
  extra = null,
  pick = null,
}: {
  title: string
  classId: string | null
  children: ReactNode
  extra?: ReactNode
  /** The search that `extra` starts. */
  pick?: ReturnType<typeof useNewPick> | null
}) {
  const t = useT()
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-text">{children}</p>
        {pick !== null ? <StartNotice start={pick.action} classId={classId ?? undefined} /> : null}
        <div className="flex flex-wrap gap-3">
          {extra}
          {classId !== null ? (
            <Button asChild variant="ghost">
              <Link to={`/classes/${classId}`}>{t('songs.approval.openClass')}</Link>
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  )
}
