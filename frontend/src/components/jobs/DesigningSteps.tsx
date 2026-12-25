import { Check, Circle } from 'lucide-react'
import { useT } from '../../i18n/I18n'

type Step = { stage: string; label: string }

/** Which step the page is at, 1-based, or null when the current stage is not a step of this list. */
export function stepNumber(steps: readonly Step[], current: string | null): number | null {
  const at = steps.findIndex((s) => s.stage === current)
  return at < 0 ? null : at + 1
}

/**
 * The checklist of the Designing page: done, current and coming steps in plain words, built from
 * the job's stage events. State is told by icon and by text, never by colour alone.
 */
export function DesigningSteps({
  steps,
  current,
  times = {},
}: {
  steps: readonly Step[]
  current: string | null
  /** A step's time to show beside it ("0:52"): how long it took, or has taken so far. */
  times?: Readonly<Record<string, string>>
}) {
  const t = useT()
  const at = steps.findIndex((s) => s.stage === current)
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t('job.steps.label')}>
      {steps.map((s, i) => {
        const done = i < at
        const now = i === at
        return (
          <li
            key={s.stage}
            aria-current={now ? 'step' : undefined}
            className={`flex items-center gap-3 text-[0.9375rem] ${now ? 'font-medium text-text' : 'text-muted'}`}
          >
            {done ? (
              <Check aria-hidden="true" size={18} className="check-pop shrink-0 text-ok" />
            ) : now ? (
              <span aria-hidden="true" className="flex size-[18px] shrink-0 items-center justify-center">
                <span className="size-3 rounded-full bg-meter shadow-lift-progress motion-safe:animate-pulse" />
              </span>
            ) : (
              <Circle aria-hidden="true" size={18} className="shrink-0" />
            )}
            <span className="flex-1">
              {s.label}
              {done ? <span className="sr-only">{t('job.steps.done')}</span> : null}
            </span>
            {(done || now) && times[s.stage] !== undefined ? (
              <span className="shrink-0 text-[0.875rem] tabular-nums text-muted">{times[s.stage]}</span>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}
