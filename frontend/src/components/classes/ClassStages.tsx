import { Check } from 'lucide-react'
import { useT } from '../../i18n/I18n'
import type { CatalogueKey } from '../../i18n/en'

export type ClassStage = 'reading' | 'designing' | 'songs' | 'save'

const STAGES: readonly { id: ClassStage; key: CatalogueKey }[] = [
  { id: 'reading', key: 'stages.reading' },
  { id: 'designing', key: 'stages.designing' },
  { id: 'songs', key: 'stages.songs' },
  { id: 'save', key: 'stages.save' },
]

/**
 * Where the class is on its way (owner, 2026-11-28): Reading, Designing, Songs, Save to MOWL. The
 * current one is filled; earlier ones are ticked. Told by text and icon, never by colour alone.
 */
export function ClassStages({ current }: { current: ClassStage }) {
  const t = useT()
  const at = STAGES.findIndex((s) => s.id === current)
  return (
    <nav aria-label={t('stages.label')}>
      <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
        {STAGES.map((stage, i) => {
          const done = i < at
          const now = i === at
          return (
            <li
              key={stage.id}
              aria-current={now ? 'step' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.875rem] ${
                now ? 'bg-text font-semibold text-surface' : done ? 'font-semibold text-ok' : 'text-muted'
              }`}
            >
              {done ? <Check aria-hidden="true" size={16} /> : <span aria-hidden="true">{String(i + 1)} ·</span>}
              {t(stage.key)}
              {done ? <span className="sr-only">{t('job.steps.done')}</span> : null}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
