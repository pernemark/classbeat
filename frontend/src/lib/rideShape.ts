// The one shape of a ride (#1658, ADR 0043 section 2): from the lengths and heights of its parts to
// the path of each bar and of the outline along the top. Pure; components/ride only draws it.

export interface RideStep {
  /** How long, in any one unit (seconds, minutes). A step that is not a finite number above 0 is left out. */
  length: number
  /** How high, as a share of `rise`, 0 to 1; a level that is not a finite number is 0. */
  level: number
  /** Steps in a row with the same zone get a seam between them. */
  zone?: number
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
  /** The narrowest the width is ever drawn, in screen px (`NARROWEST_PX`). */
  narrowest?: number
  /** The outline's width in screen px. */
  line?: number
}

/** The narrowest plot of each kind of drawing on a 320 px screen, in px (measured, rounded down). */
export const NARROWEST_PX = { chart: 210, mini: 220, editor: 254, timeline: 220 } as const

/** The wider container widths at which a drawing may be inked anew (22, 34 and 52 rem). */
export const WIDER_PX = [352, 544, 832] as const

export interface RideBar {
  /** Which of the given steps it is. */
  step: number
  /** The part's true start and end: the shoulders straddle them. */
  x0: number
  x1: number
  top: number
  /** The bar under the outline. */
  d: string
}

export interface RideSide {
  /** The step whose side it is: the taller of the two, the one that stands against the ground. */
  step: number
  /** A line just outside that side, so that it covers none of its colour. */
  d: string
}

export interface RideOutline {
  /** The first width it is for and the first it is no longer for: 0 is the narrowest, then `WIDER_PX` from 1. */
  from: number
  to: number
  /** One path along the whole top, broken where a side has no ink. */
  d: string
  /** The same line in one piece for each step, so that a part can be dashed by itself. */
  pieces: { step: number; d: string }[]
  /** The steep sides it leaves without ink. */
  sides: RideSide[]
}

export interface RideShape {
  bars: RideBar[]
  /** The outline by width, narrowest first; empty for an empty ride. */
  outlines: RideOutline[]
  /** The boundaries between neighbours of one zone, from the ground to just under the ink; empty when none. */
  seams: string
}

/** A shoulder takes at most this share of the narrower neighbour, so that a short peak keeps a top. */
const SHOULDER = 0.25

/** The least of a part's colour, in px, that must show between the ink down its sides. */
const COLOUR_PX = 3

const n = (value: number): string => String(Math.round(value * 100) / 100)

/**
 * Whether a part `px` wide keeps ink down its sides: after the ink and the casing under it (a px on
 * each side of it) at least half of it, and no less than 3 px, still shows its colour.
 */
export function takesInk(px: number, line: number): boolean {
  return px - (line + 2) >= Math.max(px / 2, COLOUR_PX)
}

export function rideShape(steps: readonly RideStep[], box: RideBox): RideShape {
  const { x = 0, width, base, rise, slant, narrowest = NARROWEST_PX.mini, line = 2 } = box
  const given = steps.map((s, step) => ({ ...s, step })).filter((s) => Number.isFinite(s.length) && s.length > 0)
  const total = box.total ?? given.reduce((sum, s) => sum + s.length, 0)
  if (!(total > 0) || given.length === 0) return { bars: [], outlines: [], seams: '' }
  let at = 0
  const flat = given.map((s) => {
    const x0 = x + (at / total) * width
    at += s.length
    const level = Number.isFinite(s.level) ? Math.min(Math.max(s.level, 0), 1) : 0
    return { step: s.step, zone: s.zone, share: s.length / total, x0, x1: x + (at / total) * width, top: base - level * rise }
  })
  const widths = [narrowest, ...WIDER_PX.filter((px) => px > narrowest)]
  /** Whether the boundary before bar `i` is inked where the drawing is `px` wide. */
  const inked = (i: number, px: number): boolean => i > 0 && i < flat.length && takesInk(flat[i - 1]!.share * px, line) && takesInk(flat[i]!.share * px, line)
  // The shoulder at the start of each bar: none at the ride's ends, and upright beside a part that is
  // too short for side ink at every width, so that it keeps its whole width in colour.
  const runs = flat.map((bar, i) => {
    const before = flat[i - 1]
    return before === undefined || !inked(i, widths.at(-1)!) ? 0 : Math.min(slant, (bar.x1 - bar.x0) * SHOULDER, (before.x1 - before.x0) * SHOULDER)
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
    return { step: bar.step, x0: bar.x0, x1: bar.x1, top: bar.top, d }
  })
  const along = (px: number): string =>
    flat
      .map((bar, i) => {
        const run = runs[i] ?? 0
        const end = `H${n(bar.x1 - (inked(i + 1, px) ? (runs[i + 1] ?? 0) : 0))}`
        if (!inked(i, px)) return `M${n(bar.x0)} ${n(bar.top)}${end}`
        return `L${n(bar.x0)} ${n((flat[i - 1]!.top + bar.top) / 2)}L${n(bar.x0 + run)} ${n(bar.top)}${end}`
      })
      .join('')
  /** `along`, cut at the middle of each inked side: a piece holds its half of both its sides. */
  const pieces = (px: number): RideOutline['pieces'] =>
    flat.map((bar, i) => {
      const [before, after] = [flat[i - 1], flat[i + 1]]
      const up = before === undefined || !inked(i, px) ? '' : `${n((before.top + bar.top) / 2)}L${n(bar.x0 + (runs[i] ?? 0))} `
      const down = after === undefined || !inked(i + 1, px) ? '' : `L${n(bar.x1)} ${n((bar.top + after.top) / 2)}`
      return { step: bar.step, d: `M${n(bar.x0)} ${up}${n(bar.top)}H${n(bar.x1 - (down === '' ? 0 : (runs[i + 1] ?? 0)))}${down}` }
    })
  const bare = (px: number): RideSide[] =>
    flat.flatMap((bar, i) => {
      const before = flat[i - 1]
      if (before === undefined || inked(i, px) || before.top === bar.top) return []
      const rising = bar.top < before.top
      // Half a px outwards at this width.
      const at = bar.x0 + ((rising ? -0.5 : 0.5) * width) / px
      return [{ step: rising ? bar.step : before.step, d: `M${n(at)} ${n(before.top)}V${n(bar.top)}` }]
    })
  const outlines = widths.reduce<RideOutline[]>((found, px, tier) => {
    const d = along(px)
    const last = found.at(-1)
    if (last?.d === d) last.to = tier + 1
    else found.push({ from: tier, to: tier + 1, d, pieces: pieces(px), sides: bare(px) })
    return found
  }, [])
  outlines.at(-1)!.to = WIDER_PX.length + 1
  const seams = flat
    .flatMap((bar, i) => {
      const before = flat[i - 1]
      return before === undefined || bar.zone === undefined || before.zone !== bar.zone
        ? []
        : [`M${n(bar.x0)} ${n(base)}V${n(bar.top + line / 2)}`]
    })
    .join('')
  return { bars, outlines, seams }
}
