import { heightShare, type Bar } from '../../lib/profile'
import { MARKER_PX } from '../../lib/rideLabels'

// The heights of the class chart, in CSS pixels: the chart is not scaled, so its text and outline are
// as large on a phone as on a desktop. Pure.

/** The hardest zone's line above the time axis: on a class page, and in every other chart. */
export const TALL_RIDE_PX = 204
export const RIDE_PX = 150
/** A class page on a phone as small as 320 x 568 (`useSmallPhone`). */
export const SHORT_RIDE_PX = 96
/** The room over the drawing's highest thing. */
export const TOP = 6
/** A marker and the gap under it. */
export const MARK_ROOM = MARKER_PX + 2

export interface PlotShape {
  /** What `heightShare` is a share of. */
  plotH: number
  axisY: number
}

/** The hardest zone's line is at the top, with room over it only for a marker that needs it. */
export function chartShape(bars: readonly Bar[], topZone: number, ride: number): PlotShape {
  const plotH = ride / heightShare(topZone)
  const over = bars.map((b) => (b.zone >= 6 ? MARK_ROOM : 0) + (b.game !== undefined ? MARK_ROOM : 0) - (ride - plotH * heightShare(b.zone)))
  return { plotH, axisY: TOP + Math.max(0, ...over) + ride }
}

/** The height of a class page's chart box with no marker over it: the hardest line, the time axis (28) and the padding. */
export const boxHeight = (small: boolean): number => TOP + (small ? SHORT_RIDE_PX : TALL_RIDE_PX) + 28 + (small ? 8 : 24)
