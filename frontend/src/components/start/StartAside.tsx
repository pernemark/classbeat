import { useT } from '../../i18n/I18n'
import { EYEBROW } from './FieldCard'

const STEPS = [1, 2, 3] as const

/** "What happens next" on the start screens, in three short steps. */
export function StartAside() {
  const t = useT()
  return (
    <aside className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5">
      <h2 className={EYEBROW}>{t('start.next.title')}</h2>
      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
        {STEPS.map((n) => (
          <li key={n} className="flex items-baseline gap-3.5">
            <span aria-hidden="true" className="w-7 font-display text-[1.375rem] leading-none text-highlight">
              {n}
            </span>
            <strong className="min-w-0 text-[0.9375rem] text-text">{t(`start.next.${n}.title`)}</strong>
          </li>
        ))}
      </ol>
    </aside>
  )
}
