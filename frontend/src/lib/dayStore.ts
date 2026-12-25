// A small value kept in this browser for at most 24 hours: what an example link and the front page's box
// hand to the start page (`exampleHandoff.ts`, `waitingWords.ts`). Nothing runs while the site is closed,
// so the age is checked on every read. Storage can be blocked or full: then nothing is kept.

export const DAY_MS = 24 * 60 * 60 * 1000

/** Whether it was kept. */
export function keepForADay(key: string, value: Record<string, unknown>, now: number): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify({ ...value, at: now }))
    return true
  } catch {
    return false
  }
}

/** The kept value, or null when there is none, it is older than a day or its time lies ahead (it only reads). */
export function keptToday(key: string, now: number): Record<string, unknown> | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return null
    const kept: unknown = JSON.parse(raw)
    if (typeof kept !== 'object' || kept === null || !('at' in kept) || typeof kept.at !== 'number') return null
    const age = now - kept.at
    return age >= 0 && age < DAY_MS ? { ...kept } : null
  } catch {
    return null
  }
}

export function dropKept(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Nothing to remove.
  }
}
