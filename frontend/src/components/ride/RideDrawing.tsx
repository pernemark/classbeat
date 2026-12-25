import type { SVGProps } from 'react'
import { BEFORE_PX, EDGE_PX, SEAM_PX, casingPx } from '../../lib/rideInk'
import { WIDER_PX, type RideShape } from '../../lib/rideShape'

// An outline for some container widths only: shown from a width on, hidden again from a wider one.
// The classes are written out for Tailwind; index 1 is `WIDER_PX[0]`.
const SHOWN_FROM = ['', 'hidden @min-[22rem]:inline', 'hidden @min-[34rem]:inline', 'hidden @min-[52rem]:inline'] as const
const HIDDEN_FROM = ['', '@min-[22rem]:hidden', '@min-[34rem]:hidden', '@min-[52rem]:hidden'] as const

function shown(from: number, to: number): string | undefined {
  const hidden = to > WIDER_PX.length ? '' : (HIDDEN_FROM[to] ?? '')
  return `${SHOWN_FROM[from] ?? ''} ${hidden}`.trim() || undefined
}

/**
 * The one drawing of a ride (#1658): flat zone bars with an ink outline along the whole top. It is a
 * group inside the caller's <svg>; the strokes keep their width in screen pixels however the drawing
 * is scaled. In the dark a thin line of ground (the casing) lies under the ink, so the outline never
 * stands next to a zone colour that is as light as it is. `rideShape` decides, for each width, which
 * parts have room for lines on their sides; a side without ink has a hairline where its colour is too
 * faint to stand against the ground (`faint`; the light theme's, the dark one needs none). The hairline
 * lies under the bars, so that only its outer half shows. The widths are those of an `@container` as
 * wide as the drawing; without one the narrowest holds.
 * `dashed` is a rough or ghost shape; a function dashes single parts (what classbeat added to a
 * reading), by the same widths, and the rest of the outline stays solid.
 */
export function RideDrawing({
  shape,
  fill,
  line = 2,
  dashed = false,
  faint,
  barProps,
}: {
  shape: RideShape
  /** The classes that paint the bar of step `i`. */
  fill: (step: number) => string
  /** The outline's width in screen pixels, as given to `rideShape`. */
  line?: number
  dashed?: boolean | ((step: number) => boolean)
  /** Whether step `i`'s colour is under 3:1 against the light ground. */
  faint?: (step: number) => boolean
  barProps?: (step: number) => SVGProps<SVGPathElement>
}) {
  const stroke = { fill: 'none', strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke' } as const
  const ink = (d: string, broken: boolean, key?: number) => (
    <path
      key={key}
      {...stroke}
      d={d}
      className="ride-outline stroke-ride-ink pointer-events-none"
      strokeWidth={line}
      strokeDasharray={broken ? '6 4' : undefined}
    />
  )
  return (
    <g className="ride-drawing">
      {shape.outlines.map((outline) => {
        const hairs = outline.sides.filter((side) => faint?.(side.step) === true)
        if (hairs.length === 0) return null
        return (
          <g key={outline.from} className={shown(outline.from, outline.to)}>
            {hairs.map((side) => (
              <path key={side.d} {...stroke} d={side.d} className="ride-hair stroke-ride-hair pointer-events-none" strokeWidth={2} />
            ))}
          </g>
        )
      })}
      {shape.bars.map((bar) => {
        const extra = barProps?.(bar.step)
        return (
          <path key={bar.step} {...extra} d={bar.d} data-x0={bar.x0} data-x1={bar.x1} className={`ride-bar ${fill(bar.step)} ${extra?.className ?? ''}`.trim()} />
        )
      })}
      {shape.outlines.map((outline) => (
        <g key={outline.from} className={shown(outline.from, outline.to)}>
          {outline.before === '' ? null : (
            // The ride before the last change, dotted.
            <g data-testid="ride-ghost">
              <path {...stroke} d={outline.before} className="ride-casing stroke-ride-casing pointer-events-none" strokeWidth={casingPx(BEFORE_PX)} />
              <path {...stroke} d={outline.before} className="ride-before stroke-ride-ink pointer-events-none" strokeWidth={BEFORE_PX} strokeDasharray="3 4" />
            </g>
          )}
          {outline.seams === '' ? null : <path {...stroke} d={outline.seams} className="ride-seam stroke-ride-ground pointer-events-none" strokeWidth={SEAM_PX} />}
          {outline.edge === '' ? null : <path {...stroke} d={outline.edge} className="ride-edge stroke-ride-ink pointer-events-none" strokeWidth={EDGE_PX} />}
          <path {...stroke} d={outline.d} className="ride-casing stroke-ride-casing pointer-events-none" strokeWidth={casingPx(line)} />
          {typeof dashed === 'function'
            ? outline.pieces.map((piece) => ink(piece.d, dashed(piece.step), piece.step))
            : ink(outline.d, dashed === true)}
        </g>
      ))}
    </g>
  )
}
