import type { RevisionSummary } from '../../api/classes'
import type { RevisionState } from '../../hooks/useClassData'
import { useT } from '../../i18n/I18n'
import { ReadFailed } from '../ReadFailed'
import { NotCurrent } from './ClassNotes'
import { Loading } from '../Loading'

/** Over the version shown: that it is an older one, that it is being read, or that it could not be. */
export function VersionNotices({
  viewing,
  current,
  busy,
  working,
  onUse,
  onBack,
  shown,
}: {
  viewing: RevisionSummary | undefined
  current: number | null
  busy: boolean
  working: boolean
  onUse: (revision: RevisionSummary) => void
  onBack: () => void
  shown: RevisionState
}) {
  const t = useT()
  return (
    <>
      {viewing !== undefined && !viewing.isCurrent ? (
        <NotCurrent
          viewing={viewing.number}
          current={current}
          busy={busy}
          working={working}
          onUse={() => {
            onUse(viewing)
          }}
          onBack={onBack}
        />
      ) : null}
      {shown.status === 'loading' ? <Loading className="m-0">{t('class.page.loadingVersion')}</Loading> : null}
      {shown.status === 'failed' ? (
        <ReadFailed failure={shown.failure} reading={shown.reading} onRetry={shown.retry} message={t('class.page.versionFailed')} />
      ) : null}
    </>
  )
}
