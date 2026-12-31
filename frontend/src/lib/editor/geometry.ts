// The editor timeline's geometry: where class time falls on the drawing, and how far a pointer
// drag of so many pixels moved a boundary. Pure.

export const VIEW_W = 720
export const LEFT = 8
export const PLOT_W = VIEW_W - LEFT * 2


/** The smallest size of a song's number on the screen, in pixels. */
export const NUMBER_PX = 11

/** The smallest height of a song's target on the screen (WCAG 2.2, target size). */
export const SONG_TARGET_PX = 24

/** A song's box is this much lower than its lane: every other song stands as much further down. */
export const SONG_STEP = 3

/**
 * The song lane of a drawing that is `svgWidthPx` wide, in drawing units: a narrow screen scales the
 * drawing down, so the number and its lane grow to keep it at least `NUMBER_PX` high on screen, and
 * a song's box at least `SONG_TARGET_PX`.
 */
export function songLane(svgWidthPx: number): { fontSize: number; height: number } {
  const perPx = svgWidthPx > 0 ? Math.max(1, VIEW_W / svgWidthPx) : 1
  const fontSize = Math.ceil(NUMBER_PX * perPx * 10) / 10
  return { fontSize, height: Math.max(26, Math.ceil(fontSize + 4 * perPx), Math.ceil(SONG_TARGET_PX * perPx) + SONG_STEP) }
}

/** The x of class time `ms` in drawing units. */
export function xOf(totalMs: number, ms: number): number {
  return totalMs <= 0 ? LEFT : LEFT + (Math.max(0, Math.min(totalMs, ms)) / totalMs) * PLOT_W
}

/** The width in drawing units of `ms` of class time. */
export function widthOf(totalMs: number, ms: number): number {
  return totalMs <= 0 ? 0 : (ms / totalMs) * PLOT_W
}

/**
 * A pointer moved `dxPx` screen pixels on a drawing that is `svgWidthPx` wide: that many whole
 * seconds of class time. A drawing with no width (not laid out yet) moves nothing.
 */
export function pxToDeltaSec(dxPx: number, svgWidthPx: number, totalSec: number): number {
  if (svgWidthPx <= 0 || totalSec <= 0) return 0
  return Math.round(((dxPx * (VIEW_W / svgWidthPx)) / PLOT_W) * totalSec)
}
