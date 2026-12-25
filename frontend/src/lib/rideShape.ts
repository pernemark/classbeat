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

export interface RideSide {
  /** The bar whose side it is: the taller of the two, the one that stands against the ground. */
  bar: number
  d: string
}

export interface RideShape {
  bars: RideBar[]
  /** One open path along the whole top; empty for an empty ride. */
  outline: string
  /** The same line in one piece for each bar, so that a part can be drawn dashed by itself. */
  tops: string[]
  /**
   * The same along the tops only where a part is too short for ink down its sides on a narrow plot: a
   * cap on each such peak and valley, so that the part's whole width shows its zone colour. Null
   * when no part is that short.
   */
  capped: string | null
  /** The steep sides `capped` leaves without ink. */
  sides: RideSide[]
  /** The plot width in px from which the shortest part is no longer narrow; 0 without time. */
  wideFrom: number
}

/** A shoulder takes at most this share of the narrower neighbour, so that a short peak keeps a top. */
const SHOULDER = 0.25

const n = (value: number): string => String(Math.round(value * 100) / 100)

/** A part narrower than this on a phone's plot, in px, has no ink down its sides there. */
const NARROW_PX = 5
const PHONE_PLOT_PX = 300

export function rideShape(steps: readonly RideStep[], box: RideBox): RideShape {
  const { x = 0, width, base, rise, slant } = box
  const total = box.total ?? steps.reduce((sum, s) => sum + s.length, 0)
  if (!(total > 0)) return { bars: [], outline: '', tops: [], capped: null, sides: [], wideFrom: 0 }
  let at = 0
  const flat = steps
    .filter((s) => s.length > 0)
    .map((s) => {
      const x0 = x + (at / total) * width
      at += s.length
      const narrow = (s.length / total) * PHONE_PLOT_PX < NARROW_PX
      return { x0, x1: x + (at / total) * width, top: base - Math.min(Math.max(s.level, 0), 1) * rise, narrow }
    })
  /** A boundary beside a short part: upright, so that the part keeps its whole width in colour. */
  const steep = (i: number): boolean => i > 0 && i < flat.length && (flat[i - 1]!.narrow || flat[i]!.narrow)
  // The shoulder at the start of each bar; none at the two ends of the ride.
  const runs = flat.map((bar, i) => {
    const before = flat[i - 1]
    return before === undefined || steep(i) ? 0 : Math.min(slant, (bar.x1 - bar.x0) * SHOULDER, (before.x1 - before.x0) * SHOULDER)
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
    return { x0: bar.x0, x1: bar.x1, top: bar.top, d }
  })
  /** The shoulder before bar `i`, from the top of the one before it to its own. */
  const shoulder = (i: number): string => {
    const [before, bar, run] = [flat[i - 1]!, flat[i]!, runs[i] ?? 0]
    return `L${n(bar.x0)} ${n((before.top + bar.top) / 2)}L${n(bar.x0 + run)} ${n(bar.top)}`
  }
  const along = (cap: boolean): string =>
    flat
      .map((bar, i) => {
        const open = cap && steep(i)
        const end = `H${n(bar.x1 - (runs[i + 1] ?? 0))}`
        if (i === 0 || open) return `M${n(bar.x0)} ${n(bar.top)}${end}`
        return `${shoulder(i)}${end}`
      })
      .join('')
  const sides = flat.flatMap((bar, i) => {
    const before = flat[i - 1]
    if (before === undefined || !steep(i) || before.top === bar.top) return []
    const d = `M${n(bar.x0)} ${n(before.top)}${shoulder(i)}`
    return [{ bar: bar.top < before.top ? i : i - 1, d }]
  })
  const tops = flat.map((bar, i) => {
    const end = `H${n(bar.x1 - (runs[i + 1] ?? 0))}`
    const after = flat[i + 1]
    const down = after === undefined ? '' : `L${n(bar.x1)} ${n((bar.top + after.top) / 2)}`
    return `${i === 0 ? `M${n(bar.x0)} ${n(bar.top)}` : `M${n(bar.x0)} ${n((flat[i - 1]!.top + bar.top) / 2)}L${n(bar.x0 + (runs[i] ?? 0))} ${n(bar.top)}`}${end}${down}`
  })
  const capped = flat.some((bar) => bar.narrow) ? along(true) : null
  const shortest = Math.min(...steps.map((s) => s.length).filter((length) => length > 0))
  return { bars, outline: along(false), tops, capped, sides, wideFrom: (NARROW_PX * total) / shortest }
}
