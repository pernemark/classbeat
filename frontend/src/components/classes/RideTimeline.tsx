import { useT } from '../../i18n/I18n'
import { LEVEL_CLASSES, startLevels } from '../../lib/rideLabels'
import { NARROWEST_PX, rideShape } from '../../lib/rideShape'
import { starts, type RidePart } from '../../lib/rideTimeline'
import { RideDrawing } from '../ride/RideDrawing'
import { isFaintZone, zoneFill } from './zoneClasses'

/**
 * The reading's ride drawn across the class (owner, 2026-11-28): one bar per part, as wide as its
 * (guessed) length and as tall as its effort, coloured by zone, with a solid outline for what the instructor asked for and a dashed one for what classbeat added, with the time each part starts and,
 * under it, each part with the instructor's own words. `pale` draws the bars without colour (the
 * design has not filled them yet). The picture has a text twin: the list says the same.
 */
export function RideTimeline({ parts, cards = true, pale = false }: { parts: readonly RidePart[]; cards?: boolean; pale?: boolean }) {
  const t = useT()
  const at = starts(parts)
  const total = parts.reduce((sum, part) => sum + part.minutes, 0)
  const labels = startLevels(at.map((minute) => (total > 0 ? minute / total : 0)))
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
            faint={pale ? undefined : (i) => isFaintZone(parts[i]?.zone ?? 1)}
            dashed={(i) => parts[i]?.added === true}
            fill={(i) => {
              const part = parts[i]
              return pale || part === undefined ? 'fill-ride-bar' : zoneFill(part.zone)
            }}
          />
        </svg>
      </div>
      {/* A start is said where it has room, as the axis of the class chart does (`startLevels`). */}
      <div aria-hidden="true" className="@container -mt-2 text-xs tabular-nums text-muted">
        <div className="flex">
          {parts.map((part, i) => {
            const level = labels[i] ?? null
            return (
              <span key={part.id} className="min-w-0 whitespace-nowrap" style={{ flex: `${String(part.minutes)} 1 0` }}>
                {level === null ? null : <span className={LEVEL_CLASSES[level]}>{t('ride.minute', { minute: at[i] ?? 0 })}</span>}
              </span>
            )
          })}
        </div>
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
