// Where each movable boundary of the editor's ride takes a press, and how wide its grip is drawn.
// Pure. All in drawing units; `unit` is how many of them a screen px is.

/** The side of a grip's pointer target, in screen px. */
export const GRIP_PX = 44

/** Half the width of a grip, in screen px. */
const HALF_PX = 5

/** The share of the way to the edge of its own target that a grip may take, so that grips stay apart. */
const OF_TARGET = 0.75

export interface GripTarget {
  /** The boundary. */
  x: number
  /** What takes a press: `from` to `to`. */
  from: number
  to: number
  /** What is drawn: always inside the target. */
  left: number
  right: number
}

/**
 * One target for each of the boundaries `xs` (in order), on a drawing `width` wide. A target is
 * `GRIP_PX` wide, moved inwards at the drawing's ends, and cut halfway to each neighbour. So targets
 * never overlap and a press takes the nearest boundary. Two boundaries at one place share the target
 * there, each its own side; one with a neighbour at its place on both sides has none.
 */
export function gripTargets(xs: readonly number[], unit: number, width: number): GripTarget[] {
  const side = GRIP_PX * unit
  return xs.map((x, i) => {
    const before = xs[i - 1]
    const after = xs[i + 1]
    const start = Math.max(0, Math.min(x - side / 2, width - side))
    const from = before === undefined ? start : Math.max(start, (before + x) / 2)
    const to = after === undefined ? start + side : Math.min(start + side, (x + after) / 2)
    const half = HALF_PX * unit
    return { x, from, to, left: x - Math.min(half, (x - from) * OF_TARGET), right: x + Math.min(half, (to - x) * OF_TARGET) }
  })
}
