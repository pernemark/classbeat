import type { SVGProps } from 'react'

/** The side of a grip's pointer target, in screen px. */
export const GRIP_PX = 44

/**
 * A boundary of the editor's ride that can be moved: a slider with a small grip under the axis, a
 * 44 px target around it, and a thin strip along the boundary that drags too. `unit` is how many
 * drawing units a screen px is.
 */
export function BoundaryGrip({ x, top, axisY, unit, ...slider }: { x: number; top: number; axisY: number; unit: number } & SVGProps<SVGGElement>) {
  const side = GRIP_PX * unit
  return (
    <g role="slider" tabIndex={0} className="group cursor-ew-resize outline-none" {...slider}>
      <rect x={x - 6} y={top} width={12} height={axisY - top} className="fill-transparent" />
      <rect x={x - side / 2} y={axisY} width={side} height={side} className="fill-transparent" />
      <line x1={x} x2={x} y1={axisY} y2={axisY + 8 * unit} className="stroke-ride-ink" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <rect data-grip x={x - 5 * unit} y={axisY + 8 * unit} width={10 * unit} height={22 * unit} rx={4 * unit} className="fill-ride-ink" />
      <rect
        x={x - side / 4}
        y={axisY + 3 * unit}
        width={side / 2}
        height={32 * unit}
        rx={6 * unit}
        className="fill-none stroke-focus opacity-0 group-focus-visible:opacity-100"
        strokeWidth={3}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  )
}
