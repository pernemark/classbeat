import { useState, type ReactNode } from 'react'
import type { ClassMessage } from '../../api/classes'
import type { InterpretationItem } from '../../api/interpretationItems'
import { NO_EXTRAS, type ReadingExtras as Extras } from '../../api/readingExtras'
import type { Confirmation } from '../../hooks/useHandoff'
import { useT } from '../../i18n/I18n'
import { interpretationNote } from '../../lib/interpretationNote'
import { rideParts } from '../../lib/rideTimeline'
import { Card } from '../ui/card'
import { AsYouAsked } from './AsYouAsked'
import { ReadingExtras } from './ReadingExtras'
import { RideTimeline } from './RideTimeline'

function Lines({ title, lines }: { title: string; lines: { id: string; text: string; quote: string | null }[] }) {
  const t = useT()
  if (lines.length === 0) return null
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h3 className="m-0 text-xs font-semibold uppercase tracking-wider text-muted">{title}</h3>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {lines.map((line) => (
          <li key={line.id}>
            {line.text}
            {line.quote !== null ? <span className="block text-sm text-muted">{t('interp.quote', { quote: line.quote })}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * The class page before any design (owner, 2026-11-28): the reading uses the whole screen. Left, wide:
 * the request (folded), the ride as a timeline with each part and the instructor's words, what could
 * not be done as asked and what was assumed, then the questions. Right, in view while scrolling: what
 * was asked, what classbeat decides, and the Design and Update buttons (`ReadingQuestions` puts them
 * there). `status` is the hand-off's own line (reading, starting, stopped).
 */
export function PlanningView({
  request,
  items,
  extras = NO_EXTRAS,
  confirm = null,
  status = null,
}: {
  request: ClassMessage | null
  items: readonly InterpretationItem[] | null
  extras?: Extras
  confirm?: Confirmation | null
  status?: ReactNode
}) {
  const t = useT()
  const [actions, setActions] = useState<HTMLElement | null>(null)
  const parts = items === null ? null : rideParts(items)
  const note = items === null ? null : interpretationNote(items)
  const hasQuestions = confirm !== null || extras.questions.length > 0 || extras.pinnedSongs.length > 0
  return (
    <div className="flex flex-wrap items-start gap-8" data-testid="planning-view">
      {/* `interpretation` marks the reading once there is one, as `InterpretationNote` does after the
          first version (the e2e specs wait for it before they release the design). */}
      <section
        className="flex min-w-0 flex-[999_1_40rem] flex-col gap-6"
        data-testid={items !== null && items.length > 0 ? 'interpretation' : undefined}
      >
        <div className="flex flex-col gap-2">
          <p className="m-0 text-xs font-semibold uppercase tracking-wider text-muted">{t('plan.step')}</p>
          <h1 className="m-0 font-display text-4xl font-extrabold leading-tight">{t('interp.title')}</h1>
          {confirm !== null ? <p className="m-0 max-w-3xl text-[1.0625rem] text-muted">{t('interp.confirm.intro')}</p> : null}
        </div>
        {status}
        {request !== null ? (
          <details className="rounded-lg border border-line bg-surface px-5 py-4">
            <summary className="cursor-pointer text-[0.9375rem] font-semibold">{t('plan.request')}</summary>
            <p className="m-0 mt-3 whitespace-pre-wrap break-words">{request.body}</p>
          </details>
        ) : null}
        {parts !== null ? (
          <Card className="flex flex-col gap-5 rounded-3xl p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 font-display text-2xl font-bold">{t('shape.title')}</h2>
              <span className="text-[0.875rem] text-muted">{t('ride.guess')}</span>
            </div>
            <RideTimeline parts={parts} />
          </Card>
        ) : null}
        {note !== null && (note.notAsked.length > 0 || note.assumed.length > 0 || (parts === null && note.shape.length > 0)) ? (
          <Card className="flex flex-col gap-4 rounded-3xl p-7">
            <Lines title={t('shape.title')} lines={parts === null ? note.shape : []} />
            <Lines title={t('interp.notAsked')} lines={note.notAsked} />
            <Lines title={t('interp.assumed')} lines={note.assumed} />
          </Card>
        ) : null}
        {hasQuestions ? (
          <Card className="flex flex-col gap-4 rounded-3xl p-7">
            <h2 className="m-0 font-display text-2xl font-bold">{t('plan.questions')}</h2>
            <ReadingExtras extras={extras} confirm={confirm} actionsTarget={actions} />
          </Card>
        ) : null}
      </section>
      <aside className="flex min-w-0 flex-[1_1_22rem] flex-col gap-4 lg:sticky lg:top-6" aria-label={t('plan.side')}>
        {items !== null && items.length > 0 ? (
          <Card className="rounded-3xl p-6">
            <AsYouAsked items={items} />
          </Card>
        ) : null}
        {confirm !== null ? <Card className="flex flex-col gap-3 rounded-3xl p-6" ref={setActions} /> : null}
      </aside>
    </div>
  )
}
