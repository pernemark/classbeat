// The light's colour changes at most three times a second, however fast the place moves (ADR 0043
// section 4, WCAG 2.3.1): a colour is held until a third of a second has passed. Pure.

export const COLOUR_HOLD_MS = 334

export interface Held {
  zone: number
  /** When the colour last changed, on the same clock as `now`. */
  since: number
}

/** What is shown now, and how long to wait before asking again (null: nothing to wait for). */
export function holdColour(held: Held, wanted: number, now: number): { held: Held; waitMs: number | null } {
  if (wanted === held.zone) return { held, waitMs: null }
  const waitMs = COLOUR_HOLD_MS - (now - held.since)
  if (waitMs > 0) return { held, waitMs }
  return { held: { zone: wanted, since: now }, waitMs: null }
}
