import type { Bar } from '../profile'

// How fast Rehearse runs the class past (ADR 0043 section 4). Pure.

/** The whole class in about this long. */
export const REHEARSE_SEC = 60
/** Never a real-time run: at least this many seconds of the class pass in each second. */
export const MIN_RATE = 2
/** How often the place moves while it runs. */
export const TICK_MS = 100
/** With reduced motion the place steps from interval to interval, this long on each at most. */
export const STEP_MS = 2000
/** And at least this long, however many intervals: a step is still read. */
const SHORTEST_STEP_MS = 1000
/** A tab that slept does not make the class jump. */
const LONGEST_TICK_MS = 500

export function rehearseRate(total: number): number {
  return Math.max(total / REHEARSE_SEC, MIN_RATE)
}

/** How long each of `count` steps stands: the whole class in about `REHEARSE_SEC`, within the bounds above. */
export function stepMs(count: number): number {
  return Math.min(STEP_MS, Math.max((REHEARSE_SEC * 1000) / Math.max(count, 1), SHORTEST_STEP_MS))
}

/** Where rehearsing starts: here, or from the start again at the end. */
export function startFrom(total: number, at: number): number {
  return at >= total - 1 ? 0 : at
}

export interface Advance {
  at: number
  /** The class is over: the place is on its last second. */
  done: boolean
}

export function advance(total: number, at: number, elapsedMs: number): Advance {
  const next = at + (Math.min(Math.max(elapsedMs, 0), LONGEST_TICK_MS) / 1000) * rehearseRate(total)
  return next >= total - 1 ? { at: Math.max(total - 1, 0), done: true } : { at: next, done: false }
}

/** The step of reduced motion: to the next interval's start. */
export function stepOn(bars: readonly Bar[], total: number, at: number): Advance {
  const next = bars.find((bar) => bar.start > at)
  return next === undefined ? { at: Math.max(total - 1, 0), done: true } : { at: next.start, done: false }
}
