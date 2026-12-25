import { useT } from '../../i18n/I18n'
import { NARROWEST_PX, rideShape } from '../../lib/rideShape'
import { starts, type RidePart } from '../../lib/rideTimeline'
import { RideDrawing } from '../ride/RideDrawing'
import { zoneFill } from './zoneClasses'

/**
 * The reading's ride drawn across the class (owner, 2026-11-28): one bar per part, as wide as its
 * (guessed) length and as tall as its effort, coloured by zone, with a solid outline for what the instructor asked for and a dashed one for what classbeat added, with the time each part starts and,
 * under it, each part with the instructor's own words. `pale` draws the bars without colour (the
 * design has not filled them yet). The picture has a text twin: the list says the same.
 */
export function RideTimeline({ parts, cards = true, pale = false }: { parts: readonly RidePart[]; cards?: boolean; pale?: boolean }) {
  const t = useT()
  const at = starts(parts)
  const shape = rideShape(
    parts.map((part) => ({ length: part.minutes, level: part.level / 100 })),
    { width: 1000, base: 112, rise: 106, slant: 3, narrowest: NARROWEST_PX.timeline },
  )
  return (
    <div className="flex flex-col gap-4" data-testid="ride-timeline">
      <div className="@container">
        <svg aria-hidden="true" viewBox="0 0 1000 112" preserveAspectRatio="none" className="block h-28 w-full">
          <RideDrawing
            shape={shape}
            dashed={(i) => parts[i]?.added === true}
            fill={(i) => {
              const part = parts[i]
              return pale || part === undefined ? 'fill-ride-bar' : zoneFill(part.zone)
            }}
          />
        </svg>
      </div>
      <div aria-hidden="true" className="-mt-2 flex text-xs tabular-nums text-muted">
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
              className={`flex flex-col gap-1 rounded-lg p-3.5 ${part.added ? 'border-2 border-dashed border-muted' : 'bg-raised'}`}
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
