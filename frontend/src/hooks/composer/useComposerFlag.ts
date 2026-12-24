import { getConnectionsView } from '../../api/connections'
import type { ReadFailure } from '../../lib/readState'
import { useRead } from '../useRead'

/** `unknown`: the read brought nothing. It is neither on nor off: the caller says so and offers `retry`. */
export type ComposerFlag = 'loading' | 'on' | 'off' | 'unknown'

export interface ComposerFlagRead {
  flag: ComposerFlag
  /** Why the flag is `unknown`; null for any other. */
  failure: ReadFailure | null
  /** A retry is open. */
  reading: boolean
  retry: () => void
}

/**
 * The effective `composer_flow` flag (ADR 0038 section 2). It is read only when `needed`, for a class
 * the server says is a composer class, so every other class never calls the connections endpoint.
 * `retry` reads it again; the flag stays `unknown` until the new answer is in, so the page under it
 * is not swapped for a loading line. There is no boolean form: a failed read that counted as "off"
 * left a queued change unsent with nothing said (#1649).
 */
export function useComposerFlag(needed: boolean): ComposerFlagRead {
  const { data, failure, reading, retry } = useRead(getConnectionsView, '', needed)
  if (data !== undefined) return { flag: data.composerFlow ? 'on' : 'off', failure: null, reading, retry }
  return { flag: failure === null ? 'loading' : 'unknown', failure, reading, retry }
}
