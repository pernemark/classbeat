import type { ReactNode } from 'react'
import type { InterpretationItem } from '../../api/interpretationItems'
import { useT } from '../../i18n/I18n'
import { rideParts } from '../../lib/rideTimeline'
import { RideShown } from '../ride/rideShown'
import { Card } from '../ui/card'
import { RideTimeline } from './RideTimeline'
import { SteerPanel } from './SteerPanel'

/**
 * The class page while its first design runs (owner, 2026-11-28): left, wide, the ride as read and the
 * job's own progress (`design`: what it is doing, step times and time left); right, "Steer the design",
 * where the instructor queues changes for after the first version.
 */
export function DesigningView({
  classId,
  version,
  items,
  design,
}: {
  classId: string
  /** Read the queued changes again when this changes (the class was read again). */
  version: unknown
  items: readonly InterpretationItem[] | null
  design: ReactNode
}) {
  const t = useT()
  const parts = items === null ? null : rideParts(items)
  return (
    <div className="flex flex-wrap items-start gap-8" data-testid="designing-view">
      <section className="flex min-w-0 flex-[999_1_40rem] flex-col gap-6">
        {parts !== null ? (
          <Card className="flex flex-col gap-4 rounded-3xl p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 font-display text-2xl font-bold">{t('shape.title')}</h2>
              <span className="text-[0.875rem] text-muted">{t('ride.guess')}</span>
            </div>
            <RideTimeline parts={parts} cards={false} />
          </Card>
        ) : null}
        <RideShown.Provider value={parts !== null}>{design}</RideShown.Provider>
      </section>
      <aside className="flex min-w-0 flex-[1_1_22rem] flex-col gap-4 lg:sticky lg:top-6" aria-label={t('steer.title')}>
        <SteerPanel classId={classId} version={version} />
      </aside>
    </div>
  )
}
