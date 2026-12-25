import { cn } from '../../lib/cn'
import { rideShape } from '../../lib/rideShape'
import { RideDrawing } from '../ride/RideDrawing'

const HEIGHTS = [34, 34, 51, 68, 51, 68, 85, 51, 51, 51, 68, 85, 85, 34]
const SHAPE = rideShape(
  HEIGHTS.map((h) => ({ length: 1, level: h / 100 })),
  { width: 200, base: 96, rise: 96, slant: 1.5 },
)

/**
 * A draft with no version yet: a rough ride with a dashed outline. It shimmers slowly (`.ghost-shimmer`,
 * motion-app.css, only under prefers-reduced-motion: no-preference) and is hidden from assistive
 * technology; the card's text says what it is.
 */
export function GhostProfile({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('ghost-shimmer h-28 rounded-md bg-raised px-4 pt-4', className)}>
      <svg viewBox="0 0 200 96" preserveAspectRatio="none" className="block h-full w-full">
        <RideDrawing shape={SHAPE} dashed fill={() => 'fill-ride-bar'} />
      </svg>
    </div>
  )
}
