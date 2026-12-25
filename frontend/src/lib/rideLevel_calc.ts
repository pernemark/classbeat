// How high a ride is at a place along it (#1665): where a mark lands. Pure.

/** The placeholder ride of a class that is not made yet (`GhostProfile`), heights out of 80. */
export const GHOST_HEIGHTS: readonly number[] = [22, 30, 38, 30, 46, 54, 38, 62, 46, 70, 54, 38, 30, 22]

export interface Step {
  length: number
  /** 0 to 1. */
  level: number
}

/** The level of the step under `fraction` (0 to 1) of the ride's length; 0 for an empty ride. */
export function levelAt(steps: readonly Step[], fraction: number): number {
  const target = fraction * steps.reduce((sum, step) => sum + step.length, 0)
  let at = 0
  for (const step of steps) {
    at += step.length
    if (target < at) return step.level
  }
  return steps.at(-1)?.level ?? 0
}
