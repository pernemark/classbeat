import { useLayoutEffect, useSyncExternalStore } from 'react'

// A page that has a bottom bar of its own takes the place of the phone's tab bar (ADR 0043 section 3:
// a composer class page). Only the page knows it, after its class is read, and the shell above it
// draws the tab bar, so the page says so here while it is mounted.

let taken = 0
const listeners = new Set<() => void>()

function change(by: number): void {
  taken += by
  for (const listener of listeners) listener()
}

/** The page's own bar is at the bottom of the screen for as long as the caller is mounted. */
export function useTakeBottom(): void {
  useLayoutEffect(() => {
    change(1)
    return () => {
      change(-1)
    }
  }, [])
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useBottomTaken(): boolean {
  return useSyncExternalStore(subscribe, () => taken > 0, () => false)
}
