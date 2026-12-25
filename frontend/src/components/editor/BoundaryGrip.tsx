import type { SVGProps } from 'react'
import { VIEW_W } from '../../lib/editor/geometry'
import { GRIP_PX, type GripTarget } from '../../lib/editor/gripTargets'

/** Half the width of the strip along a boundary, in drawing units. */
const STRIP = 6

/**
 * A boundary of the editor's ride that can be moved: a slider with a small grip under the axis, its
 * pointer target around it (`gripTargets`: 44 px, cut halfway to a neighbour), and a thin strip along
 * the boundary that drags too. `unit` is how many drawing units a screen px is.
 *
 * Boundaries a few px apart have targets of a few px. There the ways in are the keyboard (this
 * slider: a second at a time) and the seconds field with "Move end" of the block, chosen in the list
 * under the timeline (`BlockStructure`). Neither depends on how close the boundaries are.
 */
export function BoundaryGrip({ press, top, axisY, unit, ...slider }: { press: GripTarget; top: number; axisY: number; unit: number } & SVGProps<SVGGElement>) {
  const { x, from, to, left, right } = press
  const span = (a: number, b: number) => ({ x: a, width: Math.max(b - a, 0) })
  return (
    // The site's own `:focus-visible` outline is outside every layer, so only `!` turns it off here:
    // the ring below is the one that shows.
    <g role="slider" tabIndex={0} className="group cursor-ew-resize outline-none!" {...slider}>
      <rect {...span(Math.max(x - STRIP, from), Math.min(x + STRIP, to))} y={top} height={axisY - top} className="fill-transparent" />
      <rect data-press {...span(from, to)} y={axisY} height={GRIP_PX * unit} className="fill-transparent" />
      <rect {...span(Math.max(x - unit, left), Math.min(x + unit, right))} y={axisY} height={8 * unit} className="fill-ride-ink forced-colors:fill-[CanvasText]" />
      <rect data-grip {...span(left, right)} y={axisY + 8 * unit} height={22 * unit} rx={4 * unit} className="fill-ride-ink forced-colors:fill-[CanvasText]" />
      <rect
        data-ring
        {...span(Math.max(left - 5 * unit, 2 * unit), Math.min(right + 5 * unit, VIEW_W - 2 * unit))}
        y={axisY + 3 * unit}
        height={32 * unit}
        rx={6 * unit}
        className="pointer-events-none fill-none stroke-focus opacity-0 group-focus-visible:opacity-100 forced-colors:stroke-[Highlight]"
        strokeWidth={3}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  )
}
