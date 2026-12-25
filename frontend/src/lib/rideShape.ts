// The one shape of a ride (#1658, ADR 0043 section 2): from the lengths and heights of its parts to
// the path of each bar and of every line on it. Pure; components/ride only draws it, and no caller
// draws a line of its own over the bars. What a part has room for is `rideInk`'s one rule.

import { BEFORE_PX, casingPx, spare, takes } from './rideInk'

export interface RideStep {
  /** How long, in any one unit (seconds, minutes). A step that is not a finite number above 0 is left out. */
  length: number
  /** How high, as a share of `rise`, 0 to 1; a level that is not a finite number is 0. */
  level: number
  /** Steps in a row with the same zone get a seam between them, where both have room for it. */
  zone?: number
}

export interface RideBox {
  /** Where the drawing starts and how wide it is, in drawing units. */
  x?: number
  width: number
  /** The width of the container (`WIDER_PX`) in drawing units, when the drawing is less than all of it. */
  view?: number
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
  /** The step that is chosen: it gets an edge. */
  chosen?: number | null
  /** The ride before the last change, on this one's time scale: its outline is dotted behind (`RideOutline.before`). */
  before?: readonly RideStep[]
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
  /** A line on that side, to be drawn under the bars: only the half of it outside the bar shows. */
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
  /** The boundaries between neighbours of one zone, from the ground to just under the ink; empty when none. */
  seams: string
  /** The edge of the chosen step: its top and foot, and its sides where they have room; empty when none. */
  edge: string
  /**
   * The top of the ride before the last change; empty when none is given. Its sides stand inside parts of this
   * ride, so each is there only where that part keeps its colour with every line on it counted.
   */
  before: string
}

export interface RideShape {
  bars: RideBar[]
  /** The outline by width, narrowest first; empty for an empty ride. */
  outlines: RideOutline[]
}

const n = (value: number): string => String(Math.round(value * 100) / 100)

export function rideShape(steps: readonly RideStep[], box: RideBox): RideShape {
  const { x = 0, width, view = width, base, rise, slant, narrowest = NARROWEST_PX.mini, line = 2, chosen = null, before: earlier = [] } = box
  const given = steps.map((s, step) => ({ ...s, step })).filter((s) => Number.isFinite(s.length) && s.length > 0)
  const total = box.total ?? given.reduce((sum, s) => sum + s.length, 0)
  if (!(total > 0) || given.length === 0) return { bars: [], outlines: [] }
  let at = 0
  const flat = given.map((s) => {
    const x0 = x + (at / total) * width
    at += s.length
    const level = Number.isFinite(s.level) ? Math.min(Math.max(s.level, 0), 1) : 0
    return { step: s.step, zone: s.zone, share: s.length / total, x0, x1: x + (at / total) * width, top: base - level * rise }
  })
  /** The drawing's own width in px at each container width. */
  const widths = [narrowest, ...WIDER_PX.map((px) => (px * width) / view).filter((px) => px > narrowest)]
  const room = widths.map((px) => flat.map((bar) => takes(bar.share * px, line)))
  /** Whether the boundary before bar `i` is inked at a width. */
  const inked = (i: number, tier: number): boolean => room[tier]![i - 1] === 'all' && room[tier]![i] === 'all'
  // The shoulder at the start of each bar: none at the ride's ends, and upright beside a part that has no
  // side ink at any width. It takes at most a quarter of what the lines leave over of either part.
  const runs = flat.map((_, i) => {
    if (i === 0 || !inked(i, widths.length - 1)) return 0
    const left = widths.flatMap((px, tier) =>
      [i - 1, i].map((at) => (spare(flat[at]!.share * px, room[tier]![at] === 'all' ? casingPx(line) : 0) / 4) * (width / px)),
    )
    return Math.max(0, Math.min(slant, ...left))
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
  const along = (tier: number): string =>
    flat
      .map((bar, i) => {
        const run = runs[i] ?? 0
        const end = `H${n(bar.x1 - (inked(i + 1, tier) ? (runs[i + 1] ?? 0) : 0))}`
        if (!inked(i, tier)) return `M${n(bar.x0)} ${n(bar.top)}${end}`
        return `L${n(bar.x0)} ${n((flat[i - 1]!.top + bar.top) / 2)}L${n(bar.x0 + run)} ${n(bar.top)}${end}`
      })
      .join('')
  /** `along`, cut at the middle of each inked side: a piece holds its half of both its sides. */
  const pieces = (tier: number): RideOutline['pieces'] =>
    flat.map((bar, i) => {
      const [before, after] = [flat[i - 1], flat[i + 1]]
      const up = before === undefined || !inked(i, tier) ? '' : `${n((before.top + bar.top) / 2)}L${n(bar.x0 + (runs[i] ?? 0))} `
      const down = after === undefined || !inked(i + 1, tier) ? '' : `L${n(bar.x1)} ${n((bar.top + after.top) / 2)}`
      return { step: bar.step, d: `M${n(bar.x0)} ${up}${n(bar.top)}H${n(bar.x1 - (down === '' ? 0 : (runs[i + 1] ?? 0)))}${down}` }
    })
  const bare = (tier: number): RideSide[] =>
    flat.flatMap((bar, i) => {
      const before = flat[i - 1]
      if (before === undefined || inked(i, tier) || before.top === bar.top) return []
      return [{ step: bar.top < before.top ? bar.step : before.step, d: `M${n(bar.x0)} ${n(before.top)}V${n(bar.top)}` }]
    })
  const seamed = (tier: number): string =>
    flat
      .map((bar, i) => {
        const before = flat[i - 1]
        const same = before !== undefined && bar.zone !== undefined && before.zone === bar.zone
        return same && room[tier]![i - 1] !== 'none' && room[tier]![i] !== 'none' ? `M${n(bar.x0)} ${n(base)}V${n(bar.top + line / 2)}` : ''
      })
      .join('')
  const own = flat.findIndex((bar) => bar.step === chosen)
  const edged = (tier: number): string => {
    const bar = flat[own]
    if (bar === undefined) return ''
    // Where the neighbour is too short for a line beside it, that side has none either.
    const left = own === 0 ? room[tier]![own] === 'all' : inked(own, tier)
    const right = own === flat.length - 1 ? room[tier]![own] === 'all' : inked(own + 1, tier)
    if (left && right) return bars[own]!.d
    const [x0, x1] = [n(bar.x0), n(bar.x1)]
    const [from, to] = [bar.x0 + (runs[own] ?? 0), bar.x1 - (runs[own + 1] ?? 0)].map(n)
    const mid = (other: number) => n(((flat[other] ?? bar).top + bar.top) / 2)
    const start = left ? `M${x0} ${n(base)}V${mid(own - 1)}L${from!} ${n(bar.top)}` : `M${from!} ${n(bar.top)}`
    return `${start}H${to!}${right ? `L${x1} ${mid(own + 1)}V${n(base)}` : ''}M${x0} ${n(base)}H${x1}`
  }
  let then = 0
  const old = earlier
    .filter((s) => Number.isFinite(s.length) && s.length > 0 && then < total)
    .map((s) => {
      const x0 = x + (then / total) * width
      then += s.length
      return { x0, x1: x + (Math.min(then, total) / total) * width, top: base - (Number.isFinite(s.level) ? Math.min(Math.max(s.level, 0), 1) : 0) * rise }
    })
  /** The lines of `earlier` down its sides that a width has room for: by boundary, the first is 1. */
  const oldSides = (tier: number): Set<number> => {
    const under: Set<number> = new Set()
    const inside = new Map<number, number[]>()
    old.forEach((bar, i) => {
      if (i === 0 || old[i - 1]!.top === bar.top) return
      const shared = flat.findIndex((b, at) => at > 0 && Math.abs(b.x0 - bar.x0) < 0.01)
      // On a boundary of this ride it lies under that side's own ink, or there is no room for either.
      if (shared !== -1) {
        if (inked(shared, tier)) under.add(i)
        return
      }
      const at = flat.findIndex((b) => bar.x0 > b.x0 && bar.x0 < b.x1)
      inside.set(at, [...(inside.get(at) ?? []), i])
    })
    for (const [at, sides] of inside) {
      const own = room[tier]![at] === 'all' ? casingPx(line) : 0
      if (flat[at] !== undefined && spare(flat[at].share * widths[tier]!, own + sides.length * casingPx(BEFORE_PX)) >= 0) for (const i of sides) under.add(i)
    }
    return under
  }
  const behind = (tier: number): string => {
    if (old.length === 0) return ''
    const sides = oldSides(tier)
    return old
      .map((bar, i) => {
        const goesOn = i > 0 && (sides.has(i) || old[i - 1]!.top === bar.top)
        return `${goesOn ? (old[i - 1]!.top === bar.top ? '' : `V${n(bar.top)}`) : `M${n(bar.x0)} ${n(bar.top)}`}H${n(bar.x1)}`
      })
      .join('')
  }
  const outlines = widths.reduce<RideOutline[]>((found, _px, tier) => {
    const drawn = { d: along(tier), sides: bare(tier), seams: seamed(tier), edge: edged(tier), before: behind(tier) }
    const last = found.at(-1)
    if (last?.d === drawn.d && last.seams === drawn.seams && last.edge === drawn.edge && last.before === drawn.before) last.to = tier + 1
    else found.push({ from: tier, to: tier + 1, ...drawn, pieces: pieces(tier) })
    return found
  }, [])
  outlines.at(-1)!.to = WIDER_PX.length + 1
  return { bars, outlines }
}
