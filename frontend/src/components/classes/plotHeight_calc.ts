import { heightShare, type Bar } from '../../lib/profile'

// The height of the class profile's plot, in the drawing's own units. The drawing is 600 units wide and
// scales with its box, so on a phone 150 units came out about 80 px tall. A taller plot is more units
// high: the width, the text and the markers keep their size and shape. Pure.

/** The plot of every chart but the class pages'. */
export const PLOT_H = 150
/** On a class page on a phone the hardest zone's line is this far above the time axis, whatever the width. */
export const PHONE_RIDE_PX = 204
/** The room over the drawing's highest thing. */
export const TOP = 6
export const MARKER = 18
/** A marker and the gap under it. */
const MARK_ROOM = MARKER + 2

export interface PlotShape {
  /** What `heightShare` is a share of. */
  plotH: number
  axisY: number
}

/** Every other chart: the room for a flame or a bolt is always there, and grows for a game marker stacked on one. */
export function plainShape(bars: readonly Bar[]): PlotShape {
  const stacked = bars.some((b) => b.game !== undefined && b.zone >= 6)
  return { plotH: PLOT_H, axisY: TOP + (stacked ? MARK_ROOM : 0) + PLOT_H }
}

/**
 * A class page: the hardest zone's line is at the top, with room over it only for a marker that needs
 * it. `boxPx` is the drawn width in CSS pixels, 0 while it is not known.
 */
export function classShape(bars: readonly Bar[], topZone: number, units: number, boxPx: number, phone: boolean): PlotShape {
  const ride = phone && boxPx > 0 ? Math.max(PLOT_H, Math.ceil((PHONE_RIDE_PX * units) / boxPx)) : PLOT_H
  const plotH = ride / heightShare(topZone)
  const over = bars.map((b) => (b.zone >= 6 ? MARK_ROOM : 0) + (b.game !== undefined ? MARK_ROOM : 0) - (ride - plotH * heightShare(b.zone)))
  return { plotH, axisY: TOP + Math.max(0, ...over) + ride }
}
