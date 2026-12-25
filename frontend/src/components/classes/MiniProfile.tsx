import { useT } from '../../i18n/I18n'
import { cn } from '../../lib/cn'
import { NARROWEST_PX, rideShape } from '../../lib/rideShape'
import { RideDrawing } from '../ride/RideDrawing'
import { isFaintZone, zoneFill } from './zoneClasses'
import { clampZone } from '../../lib/profile'
import { lengthLabel, profileSeconds } from '../../lib/classCards'

/**
 * A small class profile on the stage (ADR 0013 sections 2 and 7): x is time, bar height and colour
 * are the zone, drawn as every ride is (`RideDrawing`). A sketch only: the full chart with axes and markers is the class page's.
 */
export function MiniProfile({
  profile,
  tall = false,
  motion,
  className,
}: {
  profile: [number, number][]
  tall?: boolean
  /**
   * How the profile moves (motion.css, CSS only): `play` draws it in on scroll and runs a playhead
   * across it all the time; `hover` runs the playhead while the pointer is on its card or row.
   */
  motion?: 'play' | 'hover'
  /** Extra classes on the picture (a taller stage on the feature card). */
  className?: string
}) {
  const t = useT() // renders again when the language changes: the length is looked up on each render
  const bars = profile.filter(([, sec]) => Number.isFinite(sec) && sec > 0)
  const total = profileSeconds(bars)
  const label =
    total > 0
      ? t('class.profile.label', { length: lengthLabel(total), count: bars.length })
      : t('class.profile.empty')
  if (total <= 0) {
    return (
      <div
        role="img"
        aria-label={label}
        className={cn('w-full rounded-md border border-dashed border-line', tall ? 'h-40' : 'h-14', className)}
      />
    )
  }
  const zones = bars.map(([zone]) => clampZone(zone))
  const shape = rideShape(
    bars.map(([, sec], i) => ({ length: sec, level: (6 + (zones[i] ?? 1) * 6.5) / 56 })),
    { width: 200, base: 56, rise: 56, slant: 0.8, narrowest: NARROWEST_PX.mini },
  )
  return (
    // The container the outline is inked by (`RideDrawing`).
    <div className="@container w-full">
      <svg
        role="img"
        aria-label={label}
        viewBox="0 0 200 56"
        preserveAspectRatio="none"
        className={cn(
          'block w-full rounded-md bg-ride-ground',
          tall ? 'h-40' : 'h-14',
          motion === 'play' && 'mini-profile--play draw-in',
          motion === 'hover' && 'mini-profile--hover',
          className,
        )}
      >
        <RideDrawing shape={shape} fill={(i) => zoneFill(zones[i] ?? 1)} faint={(i) => isFaintZone(zones[i] ?? 1)} />
        {motion ? (
          <>
            {/* what is still to come, and where the ride is now */}
            <path className="mini-veil" d="M0 0H200V56H0Z" />
            <line className="mini-playhead" x1="0" x2="0" y1="0" y2="56" />
          </>
        ) : null}
      </svg>
    </div>
  )
}
