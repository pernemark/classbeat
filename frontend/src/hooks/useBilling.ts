import { useCallback, useEffect, useState } from 'react'
import { getBilling, type Billing } from '../api/billing'
import { failureOf, type ReadFailure } from '../lib/readState'

/** `closed`: the caller may not buy (no price, no buy action). `failed`: the answer did not arrive. */
export type BillingState =
  | { status: 'loading' }
  | { status: 'closed' }
  | { status: 'failed'; failure: ReadFailure; reading?: boolean }
  | { status: 'ready'; billing: Billing }

const settled = (billing: Billing | null): BillingState =>
  billing === null ? { status: 'closed' } : { status: 'ready', billing }

export function useBilling() {
  const [state, setState] = useState<BillingState>({ status: 'loading' })
  useEffect(() => {
    const abort = new AbortController()
    getBilling(abort.signal).then(
      (found) => {
        if (!abort.signal.aborted) setState(settled(found))
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setState({ status: 'failed', failure: failureOf(error) })
      },
    )
    return () => {
      abort.abort()
    }
  }, [])

  /** Reads the quotes again without showing a loading state; the fresh view, or null when it failed. */
  const reload = useCallback(async (): Promise<Billing | null> => {
    try {
      const found = await getBilling()
      setState(settled(found))
      return found
    } catch (error) {
      // A shown view is kept; a failed one says how it failed this time.
      setState((was) => (was.status === 'failed' ? { status: 'failed', failure: failureOf(error) } : was))
      return null
    }
  }, [])

  const retry = useCallback(() => {
    setState((was) => (was.status === 'failed' ? { ...was, reading: true } : was))
    void reload()
  }, [reload])

  /** Takes the view a billing action answered with. */
  const replace = useCallback((billing: Billing) => {
    setState({ status: 'ready', billing })
  }, [])

  return { state, reload, retry, replace }
}
