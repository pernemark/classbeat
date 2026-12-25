// A placeholder class profile on the stage while the class is being made (ADR 0013 section 5).
// The bars are a fixed, invented silhouette in brand tints: it says nothing about the
// class. It pulses and its bars move like an equaliser (motion-app.css); still under reduced motion.

import { cn } from '../../lib/cn'

const HEIGHTS = [22, 30, 38, 30, 46, 54, 38, 62, 46, 70, 54, 38, 30, 22]

/** `onStage`: the same silhouette in the stage's own colours, opaque and still, to lie over a chart. */
export function GhostProfile({ onStage = false }: { onStage?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 80"
      preserveAspectRatio="none"
      className={cn(
        'ghost-bars block h-28 w-full rounded-md bg-raised motion-safe:animate-pulse',
        // No pulse: it is an opacity, and the chart underneath would show through.
        onStage && 'h-full rounded-none bg-ride-ground motion-safe:animate-none',
      )}
    >
      {HEIGHTS.map((h, i) => (
        <rect
          key={i}
          x={i * (200 / HEIGHTS.length)}
          y={80 - h}
          width={200 / HEIGHTS.length - 1}
          height={h}
          className={
            onStage ? (i % 3 === 1 ? 'fill-ride-bar/40' : 'fill-ride-grid') : i % 3 === 1 ? 'fill-ride-ghost/30' : 'fill-ride-ghost/15'
          }
        />
      ))}
    </svg>
  )
}
