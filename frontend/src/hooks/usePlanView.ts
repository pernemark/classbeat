import { useEffect, useState } from 'react'
import { getPlan, getPlanCatalogue, type CataloguePlan, type Plan } from '../api/plan'
import { useRead } from './useRead'
import type { ReadFailure } from '../lib/readState'

/** The public catalogue alone (null while unknown or after a failed call). */
export function useCatalogue(): CataloguePlan[] | null {
  return useCatalogueResult().catalogue
}

/** The catalogue, and whether its call failed (so a screen can say so instead of loading forever). */
export function useCatalogueResult(): {
  catalogue: CataloguePlan[] | null
  failed: boolean
  failure: ReadFailure | null
  reading: boolean
  retry: () => void
} {
  const read = useRead(getPlanCatalogue)
  return {
    catalogue: read.data ?? null,
    failed: read.data === undefined && read.failure !== null,
    failure: read.failure,
    reading: read.reading,
    retry: read.retry,
  }
}

export interface PlanView {
  plan: Plan | null
  catalogue: CataloguePlan[] | null
  /** Both calls have answered (or failed), so the first render does not flash a half-known state. */
  ready: boolean
}

/** The user's plan and the public catalogue, each null while unknown or after a failed call (the server still enforces). */
export function usePlanView(): PlanView {
  const [view, setView] = useState<PlanView>({ plan: null, catalogue: null, ready: false })
  useEffect(() => {
    const abort = new AbortController()
    const settle = <T,>(promise: Promise<T>): Promise<T | null> => promise.then((v) => v, () => null)
    void Promise.all([settle(getPlan(abort.signal)), settle(getPlanCatalogue(abort.signal))]).then(([plan, catalogue]) => {
      if (!abort.signal.aborted) setView({ plan, catalogue, ready: true })
    })
    return () => {
      abort.abort()
    }
  }, [])
  return view
}
