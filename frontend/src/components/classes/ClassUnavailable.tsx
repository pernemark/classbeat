import type { ClassState } from '../../hooks/useClassData'
import { useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { Card } from '../forms'
import { ReadFailed } from '../ReadFailed'
import { DiscardedClass } from './DiscardedClass'
import { Loading } from '../Loading'

/** The class page while there is no class to show: loading, not found, discarded (ADR 0039) or not loaded. */
export function ClassUnavailable({
  classId,
  state,
  onRetry,
}: {
  classId: string
  state: Exclude<ClassState, { status: 'ready' }>
  onRetry: () => void
}) {
  const t = useT()
  if (state.status === 'loading') {
    return (
      <Card title={t('class.page.loadingTitle')}>
        <Loading>{t('class.page.loading')}</Loading>
      </Card>
    )
  }
  if (state.status === 'discarded') return <DiscardedClass classId={classId} jobId={state.jobId} />
  if (state.status === 'not_found') {
    return (
      <Card title={t('class.page.notFoundTitle')}>
        <p>{t('class.page.notFound')}</p>
        <p>
          <Link to="/classes">{t('class.list.title')}</Link>
        </p>
      </Card>
    )
  }
  return (
    <Card title={t('class.page.failedTitle')}>
      <ReadFailed failure={state.failure} reading={state.reading} onRetry={onRetry} message={t('class.page.failed')} />
    </Card>
  )
}
