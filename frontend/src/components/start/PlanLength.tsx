import { useT } from '../../i18n/I18n'
import type { PlanAllowance } from '../newclass/usePlanAllowance'

/**
 * The plan's class length as a note beside the classes-left line: a skeleton line while the plan is still loading,
 * and a plain sentence when it could not be read (the server still enforces the cap).
 */
export function PlanLength({ allowed, settled }: { allowed: PlanAllowance['allowed']; settled: boolean }) {
  const t = useT()
  if (allowed !== null) {
    return (
      <p className="m-0 text-[0.875rem] text-muted" data-testid="plan-length">
        {t('start.planLength', { minutes: allowed.maxMinutes })}
      </p>
    )
  }
  if (!settled) {
    return (
      <p
        className="m-0 h-5 w-48 max-w-full rounded-sm bg-raised motion-safe:animate-pulse"
        data-testid="plan-length-loading"
        role="status"
        aria-label={t('common.loading')}
      />
    )
  }
  return (
    <p className="m-0 text-[0.875rem] text-muted" data-testid="plan-length-unknown">
      {t('start.planLength.unknown')}
    </p>
  )
}
