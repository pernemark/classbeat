// What waits longer than usual (#1727): one threshold, and how many writes are past it. `keepListening`
// counts them and `components/Loading.tsx` says it; a read times itself there.

export const SLOW_AFTER_MS = 10_000

let waiting = 0
const subscribers = new Set<() => void>()

function change(by: number): void {
  waiting += by
  for (const subscriber of subscribers) subscriber()
}

/** Counts one request that has waited long. What it returns stops counting it, and may be called again. */
export function countSlow(): () => void {
  let counted = true
  change(1)
  return () => {
    if (!counted) return
    counted = false
    change(-1)
  }
}

export const isSlow = (): boolean => waiting > 0

export function subscribeSlow(subscriber: () => void): () => void {
  subscribers.add(subscriber)
  return () => {
    subscribers.delete(subscriber)
  }
}
