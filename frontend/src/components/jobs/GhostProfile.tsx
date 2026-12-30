// A placeholder ride while the class is being made (ADR 0013 section 5): a fixed, invented shape with a
// dashed outline, which says nothing about the class. It pulses and breathes from its foot
// (motion-app.css); still under reduced motion.

import { cn } from '../../lib/cn'
import { rideShape } from '../../lib/rideShape'
import { RideDrawing } from '../ride/RideDrawing'

const HEIGHTS = [22, 30, 38, 30, 46, 54, 38, 62, 46, 70, 54, 38, 30, 22]
const SHAPE = rideShape(
  HEIGHTS.map((h) => ({ length: 1, level: h / 80 })),
  { width: 200, base: 80, rise: 80, slant: 1.5 },
)

/** `onStage`: the same ride on the chart's own ground, opaque and still, to lie over a chart. */
export function GhostProfile({ onStage = false, className }: { onStage?: boolean; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 80"
      preserveAspectRatio="none"
      className={cn(
        'ghost-bars block h-28 w-full rounded-md bg-raised motion-safe:animate-pulse',
        // No pulse: it is an opacity, and the chart underneath would show through.
        onStage && 'h-full rounded-none bg-ride-ground motion-safe:animate-none',
        className,
      )}
    >
      <RideDrawing shape={SHAPE} dashed fill={() => 'fill-ride-bar'} />
    </svg>
  )
}
