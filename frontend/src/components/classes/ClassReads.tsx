import type { Read } from '../../hooks/useRead'
import { useSubmitPending } from '../../hooks/useSubmitPending'
import { useT } from '../../i18n/I18n'
import { ReadFailed } from '../ReadFailed'
import { TryAgain } from '../TryAgain'

/**
 * The class page's reads that have no card of their own, shown when one brings nothing: the queued
 * change that waits to be sent, and whether the class is a studio class (`useClassKind`).
 */
export function ClassReads({
  classId,
  hasVersion,
  idle,
  reload,
  kind,
}: {
  classId: string
  hasVersion: boolean
  idle: boolean
  reload: () => void
  kind: Pick<Read<unknown>, 'failure' | 'reading' | 'retry'> | null
}) {
  const t = useT()
  // A change queued while designing becomes a revision once the first version is there.
  const queued = useSubmitPending(classId, hasVersion, idle, reload)
  return (
    <>
      {queued.failure !== null ? (
        <ReadFailed failure={queued.failure} reading={queued.reading} onRetry={queued.retry} message={queued.message ?? t('cw.approve.checkFailed')} />
      ) : null}
      {queued.unanswered ? (
        <TryAgain sending={queued.reading} onRetry={queued.retry}>
          {t('cw.lost.submit')}
        </TryAgain>
      ) : null}
      {kind !== null && kind.failure !== null ? (
        <ReadFailed failure={kind.failure} reading={kind.reading} onRetry={kind.retry} />
      ) : null}
    </>
  )
}
