// The way from one rough shape to another (#1662): the parts' edges stay where either shape has one and
// the heights move between the two. Pure; components/start/StartRide draws it.

export interface MorphStep {
  length: number
  /** 0 to 1. */
  level: number
  zone: number
}

/** The step that covers the place `at`, a share of the whole. */
function stepAt(steps: readonly MorphStep[], total: number, at: number): MorphStep | undefined {
  let end = 0
  return steps.find((step) => (end += step.length / total) > at) ?? steps.at(-1)
}

const lengthOf = (steps: readonly MorphStep[]) => steps.reduce((sum, step) => sum + step.length, 0)

/** Where the parts end, as shares of the whole. */
function edges(steps: readonly MorphStep[], total: number): number[] {
  let end = 0
  return steps.map((step) => (end += step.length / total))
}

/** Parts thinner than this share are not worth an edge of their own on the way. */
const SLIVER = 0.004

/**
 * The shape `t` (0 to 1) of the way from `from` to `to`, its lengths as shares. At 1 it is `to`; an empty
 * end is taken as the other.
 */
export function mixSteps(from: readonly MorphStep[], to: readonly MorphStep[], t: number): MorphStep[] {
  const [a, b] = [lengthOf(from), lengthOf(to)]
  if (t >= 1 || !(a > 0) || !(b > 0)) return [...to]
  const eased = 1 - (1 - Math.max(t, 0)) ** 3
  const cuts: number[] = []
  for (const cut of [...edges(from, a), ...edges(to, b)].sort((x, y) => x - y)) {
    if (cut - (cuts.at(-1) ?? 0) >= SLIVER && cut <= 1 - SLIVER) cuts.push(cut)
  }
  const out: MorphStep[] = []
  let start = 0
  for (const end of [...cuts, 1]) {
    const middle = (start + end) / 2
    const was = stepAt(from, a, middle)!
    const is = stepAt(to, b, middle)!
    out.push({ length: end - start, level: was.level + (is.level - was.level) * eased, zone: is.zone })
    start = end
  }
  return out
}
