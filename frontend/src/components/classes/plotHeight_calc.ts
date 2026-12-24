// The height of the class profile's plot, in the drawing's own units. The drawing is 600 units wide and
// scales with its box, so on a phone 150 units came out about 83 px tall. A taller plot is more units
// high: the width, the text and the markers keep their size and shape. Pure.

/** The plot of every chart, and of a class page on a wide screen. */
export const PLOT_H = 150
/** How tall the plot is on a class page on a phone, whatever its width. */
export const PHONE_PLOT_PX = 210

/** `boxPx`: the drawn width in CSS pixels, 0 while it is not known. */
export function plotHeight(boxPx: number, units: number, phone: boolean): number {
  if (!phone || boxPx <= 0) return PLOT_H
  return Math.max(PLOT_H, Math.round((PHONE_PLOT_PX * units) / boxPx))
}
