import { useT } from '../../i18n/I18n'
import { starts, type RidePart } from '../../lib/rideTimeline'

const ZONE_BG = ['', 'bg-zone-1', 'bg-zone-2', 'bg-zone-3', 'bg-zone-4', 'bg-zone-5'] as const

/**
 * The reading's ride drawn across the class (owner, 2026-11-28): one bar per part, as wide as its
 * (guessed) length and as tall as its effort, coloured by zone, with the time each part starts and,
 * under it, each part with the instructor's own words. `pale` draws the bars without colour (the
 * design has not filled them yet). The picture has a text twin: the list says the same.
 */
export function RideTimeline({ parts, cards = true, pale = false }: { parts: readonly RidePart[]; cards?: boolean; pale?: boolean }) {
  const t = useT()
  const at = starts(parts)
  return (
    <div className="flex flex-col gap-4" data-testid="ride-timeline">
      <div aria-hidden="true" className="flex h-28 items-end gap-1">
        {parts.map((part) => (
          <div
            key={part.id}
            className={`rounded-t-[10px] rounded-b-[4px] ${pale ? 'bg-line' : ZONE_BG[part.zone]} ${part.added ? 'opacity-60' : ''}`}
            style={{ flex: `${String(part.minutes)} 1 0`, height: `${String(part.level)}%` }}
          />
        ))}
      </div>
      <div aria-hidden="true" className="-mt-2 flex gap-1 text-xs tabular-nums text-muted">
        {parts.map((part, i) => (
          <span key={part.id} className="min-w-0 overflow-hidden" style={{ flex: `${String(part.minutes)} 1 0` }}>
            {t('ride.minute', { minute: at[i] ?? 0 })}
          </span>
        ))}
      </div>
      {cards ? (
        <ol className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3 p-0" aria-label={t('shape.title')}>
          {parts.map((part, i) => (
            <li
              key={part.id}
              className={`flex flex-col gap-1 rounded-xl p-3.5 ${part.added ? 'border border-dashed border-line' : 'bg-raised'}`}
            >
              <span className="font-semibold">{t('ride.part', { n: i + 1, title: part.title })}</span>
              <span className="text-[0.875rem] text-muted">
                {part.added ? t('ride.added') : part.quote !== null ? t('interp.quote', { quote: part.quote }) : null}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}
