import { Fragment, type SVGProps } from 'react'
import type { RideShape } from '../../lib/rideShape'

// Where a plot is wide enough for its shortest part, that part has ink down its sides too: the classes
// for the capped and the full outline, by the container width (px) from which every part is wide.
const WIDE_AT = [
  { px: 544, capped: '@min-[34rem]:hidden', road: 'hidden @min-[34rem]:inline' },
  { px: 832, capped: '@min-[52rem]:hidden', road: 'hidden @min-[52rem]:inline' },
] as const

/**
 * The one drawing of a ride (#1658): flat zone bars with an ink outline along the whole top. It is a
 * group inside the caller's <svg>; the strokes keep their width in screen pixels however the drawing
 * is scaled. In the dark a thin line of ground (the casing) lies under the ink, so the outline never
 * stands next to a zone colour that is as light as it is. On a narrow plot a very short part has ink
 * on its top only, and a hairline on a side whose colour is too faint to stand against the ground
 * (`faint`; the light theme's, the dark one needs none). `dashed` is a rough or ghost shape; a function
 * dashes single parts (what classbeat added to a reading), the rest of the outline stays solid.
 */
export function RideDrawing({
  shape,
  fill,
  line = 2,
  dashed = false,
  faint,
  ghost,
  barProps,
}: {
  shape: RideShape
  /** The classes that paint bar `i`. */
  fill: (i: number) => string
  /** The outline's width in screen pixels. */
  line?: number
  dashed?: boolean | ((i: number) => boolean)
  /** Whether bar `i`'s colour is under 3:1 against the light ground. */
  faint?: (i: number) => boolean
  /** The outline of the ride as it was, dotted behind this one. */
  ghost?: string
  barProps?: (i: number) => SVGProps<SVGPathElement>
}) {
  const stroke = { fill: 'none', strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke' } as const
  const outline = (d: string, kind: string, at: string, broken = dashed === true) => (
    <g className={at || undefined}>
      <path {...stroke} d={d} className="ride-casing stroke-ride-casing pointer-events-none" strokeWidth={line + 2} />
      <path
        {...stroke}
        d={d}
        className={`${kind} stroke-ride-ink pointer-events-none`}
        strokeWidth={line}
        strokeDasharray={broken ? '6 4' : undefined}
      />
    </g>
  )
  const wide = WIDE_AT.find((at) => shape.wideFrom <= at.px)
  return (
    <g className="ride-drawing">
      {shape.bars.map((bar, i) => {
        const extra = barProps?.(i)
        return <path key={i} {...extra} d={bar.d} data-x0={bar.x0} data-x1={bar.x1} className={`ride-bar ${fill(i)} ${extra?.className ?? ''}`.trim()} />
      })}
      {ghost === undefined ? null : (
        <g data-testid="ride-ghost">
          <path {...stroke} d={ghost} className="ride-casing stroke-ride-casing pointer-events-none" strokeWidth={4} />
          <path {...stroke} d={ghost} className="stroke-ride-ink pointer-events-none" strokeWidth={2.5} strokeDasharray="3 4" />
        </g>
      )}
      {typeof dashed === 'function' ? (
        // Each part's own piece of the outline; a part of a reading is never too short for its sides.
        shape.tops.map((d, i) => <Fragment key={i}>{outline(d, 'ride-outline', '', dashed(i))}</Fragment>)
      ) : shape.capped === null ? (
        outline(shape.outline, 'ride-outline', '')
      ) : (
        <>
          <g className={wide?.capped}>
            {shape.sides
              .filter((side) => faint?.(side.bar) === true)
              .map((side) => (
                <path key={side.d} {...stroke} d={side.d} className="ride-hair stroke-ride-hair pointer-events-none" strokeWidth={1} />
              ))}
          </g>
          {outline(shape.capped, 'ride-outline', wide?.capped ?? '')}
          {wide === undefined ? null : outline(shape.outline, 'ride-road', wide.road)}
        </>
      )}
    </g>
  )
}
