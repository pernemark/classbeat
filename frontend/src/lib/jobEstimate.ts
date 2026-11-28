// How long a job's steps take and roughly how long is left (owner, 2026-11-28: the page must say what
// is going on, not only animate). Pure: step times come from the server's event times; what is left is
// a typical length per stage, so the page always says "about". A step past its typical length is
// "taking longer than usual", never a negative or made-up figure.

/** Typical seconds per stage, from what these steps usually take. A stage not listed counts as DEFAULT. */
const TYPICAL: Readonly<Record<string, number>> = {
  pool_search: 60,
  pool_write: 10,
  pool_analyse: 90,
  choose: 90,
  prepare: 5,
  create: 5,
  fill: 10,
  attach: 20,
  music: 60,
  design: 150,
  revise: 120,
  read: 5,
  save: 20,
  verify: 10,
  fit: 15,
  apply: 10,
}
const DEFAULT = 60

export function typicalSeconds(stage: string): number {
  return TYPICAL[stage] ?? DEFAULT
}

export interface StepTime {
  stage: string
  /** Seconds the step took (done) or has taken so far (current); null when the times are not known. */
  seconds: number | null
}

/** The time each started step took, in order; the last one runs until `now`. */
export function stepTimes(starts: readonly { stage: string; at: number | null }[], now: number): StepTime[] {
  return starts.map((s, i) => {
    const next = starts[i + 1]
    const end = next === undefined ? now : next.at
    return { stage: s.stage, seconds: s.at === null || end === null ? null : Math.max(0, Math.round((end - s.at) / 1000)) }
  })
}

export interface Estimate {
  /** Seconds left, about; null when the current step is past its typical length and nothing follows. */
  secondsLeft: number | null
  /** The current step runs past its typical length. */
  slow: boolean
}

/** What is left: the rest of the current step (by its typical length) and every step after it. */
export function estimate(steps: readonly { stage: string }[], current: string | null, currentSeconds: number | null): Estimate {
  const at = steps.findIndex((s) => s.stage === current)
  if (at < 0) return { secondsLeft: steps.reduce((sum, s) => sum + typicalSeconds(s.stage), 0), slow: false }
  const typical = typicalSeconds(steps[at]!.stage)
  const done = currentSeconds ?? 0
  const slow = done > typical
  const rest = steps.slice(at + 1).reduce((sum, s) => sum + typicalSeconds(s.stage), 0)
  const here = slow ? 0 : typical - done
  const left = here + rest
  return { secondsLeft: slow && rest === 0 ? null : left, slow }
}

/** "1:05", "12:40": minutes and seconds. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`
}
