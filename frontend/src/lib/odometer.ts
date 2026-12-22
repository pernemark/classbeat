// The digit maths of a rolling number (ADR 0013 section 2, amendment of 2026-12-22). Pure.
//
// A reel is a column of digits. A position is a place on that column, counted in digits: 3 shows a
// 3, 3.5 is half-way to the 4, 13 shows a 3 again. A digit keeps its place counted from the right,
// so units stay units when the number gets longer or shorter.

export interface Reel {
  /** The place counted from the right of the text (0 is the last character). */
  place: number
  start: number
  end: number
}

export type Cell = { char: string; reel: Reel | null }

const isDigit = (char: string | undefined): char is string => char !== undefined && /^[0-9]$/.test(char)
const mod = (n: number) => ((n % 10) + 10) % 10

/**
 * The cells of `after`, left to right. A digit that has to move carries a reel: it goes forward when
 * `up` and backward otherwise, from where it is now (`positions`, by place, for a number that is
 * still rolling) or from the digit `before` had there. A new place starts from 0. A character that is
 * not a digit, and a digit that already shows, stand still.
 */
export function planRoll(before: string, after: string, up: boolean, positions?: ReadonlyMap<number, number>): Cell[] {
  return [...after].map((char, index) => {
    if (!isDigit(char)) return { char, reel: null }
    const place = after.length - 1 - index
    const old = before[before.length - 1 - place]
    const start = positions?.get(place) ?? (isDigit(old) ? Number(old) : 0)
    const travel = mod(up ? Number(char) - start : start - Number(char))
    // A whole turn to the digit already shown (rounding error) is no move at all.
    if (travel < 1e-6 || travel > 10 - 1e-6) return { char, reel: null }
    return { char, reel: { place, start, end: up ? start + travel : start - travel } }
  })
}

/**
 * The digits a reel needs, top to bottom, and how far up (percent of the column's own height) the
 * column is drawn at its start and at its end.
 */
export function reelStrip({ start, end }: Reel): { digits: number[]; from: number; to: number } {
  const low = Math.floor(Math.min(start, end))
  const high = Math.ceil(Math.max(start, end))
  const digits = Array.from({ length: high - low + 1 }, (_, i) => mod(low + i))
  const shift = (position: number) => (-(position - low) * 100) / digits.length
  return { digits, from: shift(start), to: shift(end) }
}

/** Where a reel is after `progress` (0 to 1, already eased) of its way. */
export function reelPosition({ start, end }: Reel, progress: number): number {
  return start + (end - start) * progress
}
