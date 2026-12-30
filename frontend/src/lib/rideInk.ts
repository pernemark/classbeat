// What may be drawn over the zone colours of a ride (#1658, ADR 0043 section 2). One rule for every
// line that stands on a part's sides: after all of them at least half of the part's width, and no less
// than 3 px, shows its colour. Pure; `rideShape` asks it for each part at each width.

const COLOUR_PX = 3
/** A seam between neighbours of one zone, and the edge of the chosen part, in px. */
export const SEAM_PX = 1
export const EDGE_PX = 3
/** The dotted outline of the ride before the last change (#1661), in px. */
export const BEFORE_PX = 2
/** The casing is a px wider than the ink on each side of it. */
export const casingPx = (line: number): number => line + 2

/** The px a part `px` wide has left over once `cover` px of it are drawn over; under 0 it does not fit. */
export function spare(px: number, cover: number): number {
  return px - cover - Math.max(px / 2, COLOUR_PX)
}

/**
 * How much a part `px` wide takes down its two sides. `all`: the chosen edge, the casing and the ink
 * (they lie on each other, so together they cover the widest of them), and seams. `seams`: those only.
 * `none`: not even those; the cap on its top is all that is drawn over it. So what does not fit is left
 * out in the order edge, ink with its casing, seams.
 */
export function takes(px: number, line: number): 'all' | 'seams' | 'none' {
  if (spare(px, Math.max(casingPx(line), EDGE_PX)) >= 0) return 'all'
  return spare(px, SEAM_PX) >= 0 ? 'seams' : 'none'
}
