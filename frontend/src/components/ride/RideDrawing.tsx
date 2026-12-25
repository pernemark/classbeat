import type { SVGProps } from 'react'
import type { RideShape } from '../../lib/rideShape'

// The large chart's line where its plot is wide (a dense ride is only drawn large).
const WIDE_LINE = '@min-[34rem]:[stroke-width:3]'
const WIDE_CASING = '@min-[34rem]:[stroke-width:5]'

/**
 * The one drawing of a ride (#1658): flat zone bars with an ink outline along the whole top. It is a
 * group inside the caller's <svg>; the strokes keep their width in screen pixels however the drawing
 * is scaled. In the dark a thin line of ground (the casing) lies under the ink, so the outline never
 * stands next to a zone colour that is as light as it is. `dashed` is a rough or ghost shape.
 */
export function RideDrawing({
  shape,
  fill,
  line = 2,
  dashed = false,
  dense = false,
  barProps,
}: {
  shape: RideShape
  /** The classes that paint bar `i`. */
  fill: (i: number) => string
  /** The outline's width in screen pixels. */
  line?: number
  dashed?: boolean
  /** Parts too short for the full line on a narrow plot: 2 px there, `line` where the plot is wide. */
  dense?: boolean
  barProps?: (i: number) => SVGProps<SVGPathElement>
}) {
  const width = dense ? 2 : line
  const stroke = { d: shape.outline, fill: 'none', strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke' } as const
  return (
    <g className="ride-drawing">
      {shape.bars.map((bar, i) => {
        const extra = barProps?.(i)
        return <path key={i} {...extra} d={bar.d} data-x0={bar.x0} data-x1={bar.x1} className={`ride-bar ${fill(i)} ${extra?.className ?? ''}`.trim()} />
      })}
      <path {...stroke} className={`ride-casing stroke-ride-casing pointer-events-none ${dense ? WIDE_CASING : ''}`.trim()} strokeWidth={width + 2} />
      <path
        {...stroke}
        className={`ride-outline stroke-ride-ink pointer-events-none ${dense ? WIDE_LINE : ''}`.trim()}
        strokeWidth={width}
        strokeDasharray={dashed ? '6 4' : undefined}
      />
    </g>
  )
}
