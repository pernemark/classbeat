import type { ReactNode } from 'react'
import type { ClassSummary } from '../../api/classes'
import { useT } from '../../i18n/I18n'
import { classStatus } from '../../lib/classCards'
import { Link } from '../../router/Router'
import { Button } from '../ui/button'
import { Chip } from '../ui/chip'
import { ClassFacts } from './ClassFacts'
import { MiniProfile } from './MiniProfile'
import { ZoneLegend } from './ZoneLegend'

/**
 * The newest class with a version, large (ADR 0013 Afterburn A3): the profile on the stage with a
 * zone legend, the status, the title, the user's request as a quote (two lines at most, #1234),
 * Time, TSS and Songs, Open class and the row's other actions.
 */
export function ClassFeature({ cls, actions, corner }: { cls: ClassSummary; actions?: ReactNode; corner?: ReactNode }) {
  const t = useT()
  const status = classStatus(cls)
  return (
    <article
      aria-labelledby={`feature-${cls.id}`}
      className="glow-card relative flex flex-col overflow-hidden rounded-xl border border-line bg-surface lg:flex-row"
    >
      {corner ? <div className="absolute top-0.5 right-0.5 z-10">{corner}</div> : null}
      <div className="flex min-w-0 flex-col gap-3 bg-ride-ground p-5 sm:p-7 lg:flex-[3]">
        <span className="text-xs font-semibold text-ride-label">
          {t('class.list.latest')}
        </span>
        <MiniProfile profile={cls.profile} motion="hover" className="h-40 sm:h-48" />
        <ZoneLegend />
      </div>
      <div className="flex min-w-0 flex-col gap-4 p-5 sm:p-7 lg:flex-[2]">
        <Chip tone={status.tone} dot className="self-start text-left">
          {status.label}
        </Chip>
        <h2 id={`feature-${cls.id}`} className="m-0 font-display text-2xl font-extrabold sm:text-3xl">
          <Link to={`/classes/${cls.id}`} className="text-text no-underline hover:underline focus-visible:underline">
            {cls.title}
          </Link>
        </h2>
        {cls.request !== null && (
          <blockquote className="m-0 line-clamp-2 border-l-2 border-line pl-3 text-sm text-muted italic">
            {cls.request}
          </blockquote>
        )}
        <ClassFacts cls={cls} showSongs />
        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          <Button asChild>
            <Link to={`/classes/${cls.id}`}>
              {t('class.list.open')}
            </Link>
          </Button>
          {actions}
        </div>
      </div>
    </article>
  )
}
