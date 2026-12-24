import { lazy, Suspense } from 'react'
import type { ComposerFlag } from '../../hooks/composer/useComposerFlag'
import { useT } from '../../i18n/I18n'
import { UncertainWrite } from '../classes/UncertainWrite'
import type { SaveFlow } from '../classes/useSaveFlow'
import type { PlayerFlow } from '../classes/useSendToPlayer'
import { Notice } from '../forms'
import { sendOf } from '../player/operations'
import { Button } from '../ui/button'

// The undecided player sends load only for a user who has the player (`player.offered`).
const UncertainPlayer = lazy(() => import('../player/UncertainPlayer').then((m) => ({ default: m.UncertainPlayer })))

/** What stands over the composer class: the paused or unread composer flag, and the writes with no known outcome. */
export function WorkspaceTop({
  classId,
  flag,
  onRetryFlag,
  stepSaysCheck,
  save,
  player,
  onChanged,
}: {
  classId: string
  flag: Exclude<ComposerFlag, 'loading'>
  onRetryFlag: () => void
  /** The next step says already that the check failed. */
  stepSaysCheck: boolean
  save: SaveFlow
  player: PlayerFlow
  onChanged: () => void
}) {
  const t = useT()
  return (
    <>
      {flag === 'off' ? <Notice>{t('cw.paused')}</Notice> : null}
      {flag === 'unknown' && !stepSaysCheck ? (
        <div className="flex flex-wrap items-center gap-3">
          <Notice>{t('cw.approve.checkFailed')}</Notice>
          <Button variant="secondary" onClick={onRetryFlag}>
            {t('cw.approve.checkRetry')}
          </Button>
        </div>
      ) : null}
      <UncertainWrite classId={classId} version={save.version} onDecided={save.decided} onChanged={onChanged} />
      {player.offered ? (
        <Suspense fallback={null}>
          <UncertainPlayer keep={sendOf(classId)} version={player.version} onDecided={player.onDecided} onChanged={onChanged} />
        </Suspense>
      ) : null}
    </>
  )
}
