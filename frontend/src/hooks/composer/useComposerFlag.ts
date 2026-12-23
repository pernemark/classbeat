import { useCallback, useEffect, useState } from 'react'
import { getConnectionsView } from '../../api/connections'

/** `unknown`: the read failed. */
export type ComposerFlag = 'loading' | 'on' | 'off' | 'unknown'

/**
 * The effective `composer_flow` flag (ADR 0038 section 2). It is read only when `needed`, for a class
 * the server says is a composer class, so every other class never calls the connections endpoint.
 * `retry` reads it again; the flag stays `unknown` until the new answer is in, so the page under it
 * is not swapped for a loading line.
 */
export function useComposerFlagState(needed: boolean): { flag: ComposerFlag; retry: () => void } {
  const [flag, setFlag] = useState<ComposerFlag>('loading')
  const [round, setRound] = useState(0)
  const retry = useCallback(() => {
    setRound((n) => n + 1)
  }, [])
  useEffect(() => {
    if (!needed) return
    let alive = true
    getConnectionsView().then(
      (view) => {
        if (alive) setFlag(view.composerFlow ? 'on' : 'off')
      },
      () => {
        if (alive) setFlag('unknown')
      },
    )
    return () => {
      alive = false
    }
  }, [needed, round])
  return { flag, retry }
}

/**
 * The flag as a boolean: `null` until it is known. A failed read counts as `onError` (default on):
 * the server answers `feature_off` if it is off. A caller that would offer something the server
 * refuses with the flag off passes `false`, so a failed read hides it.
 */
export function useComposerFlag(needed: boolean, onError = true): boolean | null {
  const { flag } = useComposerFlagState(needed)
  if (flag === 'loading') return null
  return flag === 'unknown' ? onError : flag === 'on'
}
