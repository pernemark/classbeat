// The one shape of a ride (#1658, ADR 0043 section 2): from the lengths and heights of its parts to
// the path of each bar and of the outline along the top. Pure; components/ride only draws it.

export interface RideStep {
  /** How long, in any one unit (seconds, minutes). */
  length: number
  /** How high, as a share of `rise`, 0 to 1. */
  level: number
}

export interface RideBox {
  /** Where the drawing starts and how wide it is, in drawing units. */
  x?: number
  width: number
  /** The length the width stands for; the sum of the steps when not given. */
  total?: number
  /** The y of the ground. */
  base: number
  /** The height of a level of 1. */
  rise: number
  /** Half the run of the slanted shoulder between two steps. */
  slant: number
}

export interface RideBar {
  /** The part's true start and end: the shoulders straddle them. */
  x0: number
  x1: number
  top: number
  /** The bar under the outline. */
  d: string
}

export interface RideShape {
  bars: RideBar[]
  /** One open path along the whole top; empty for an empty ride. */
  outline: string
}

/** A shoulder takes at most this share of the narrower neighbour, so that a short peak keeps a top. */
const SHOULDER = 0.25

const n = (value: number): string => String(Math.round(value * 100) / 100)

/** A part this narrow on the narrowest plots, in px: full outlines would run into each other. */
const DENSE_PX = 5
const PHONE_PLOT_PX = 300

/** Whether a ride has parts so short that its outline is drawn thinner on a narrow plot. */
export function isDense(lengths: readonly number[]): boolean {
  const total = lengths.reduce((sum, length) => sum + length, 0)
  return lengths.some((length) => length > 0 && (length / total) * PHONE_PLOT_PX < DENSE_PX)
}

export function rideShape(steps: readonly RideStep[], box: RideBox): RideShape {
  const { x = 0, width, base, rise, slant } = box
  const total = box.total ?? steps.reduce((sum, s) => sum + s.length, 0)
  if (!(total > 0)) return { bars: [], outline: '' }
  let at = 0
  const flat = steps
    .filter((s) => s.length > 0)
    .map((s) => {
      const x0 = x + (at / total) * width
      at += s.length
      return { x0, x1: x + (at / total) * width, top: base - Math.min(Math.max(s.level, 0), 1) * rise }
    })
  // The shoulder at the start of each bar; none at the two ends of the ride.
  const runs = flat.map((bar, i) => {
    const before = flat[i - 1]
    return before === undefined ? 0 : Math.min(slant, (bar.x1 - bar.x0) * SHOULDER, (before.x1 - before.x0) * SHOULDER)
  })
  const bars = flat.map((bar, i) => {
    const before = flat[i - 1] ?? bar
    const after = flat[i + 1] ?? bar
    const [left, right] = [runs[i] ?? 0, runs[i + 1] ?? 0]
    const d = [
      `M${n(bar.x0)} ${n(base)}`,
      `V${n((before.top + bar.top) / 2)}`,
      `L${n(bar.x0 + left)} ${n(bar.top)}`,
      `H${n(bar.x1 - right)}`,
      `L${n(bar.x1)} ${n((bar.top + after.top) / 2)}`,
      `V${n(base)}Z`,
    ].join('')
    return { ...bar, d }
  })
  const outline = flat
    .map((bar, i) => {
      const before = flat[i - 1]
      const end = `H${n(bar.x1 - (runs[i + 1] ?? 0))}`
      if (before === undefined) return `M${n(bar.x0)} ${n(bar.top)}${end}`
      return `L${n(bar.x0)} ${n((before.top + bar.top) / 2)}L${n(bar.x0 + (runs[i] ?? 0))} ${n(bar.top)}${end}`
    })
    .join('')
  return { bars, outline }
}
