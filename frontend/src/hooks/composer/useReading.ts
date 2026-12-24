import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../../api/client'
import { getInterpretation } from '../../api/interpret'
import type { InterpretationItem } from '../../api/interpretationItems'
import { NO_EXTRAS, type ReadingExtras } from '../../api/readingExtras'
import { failureOf, type ReadFailure } from '../../lib/readState'

export interface Reading {
  items: InterpretationItem[] | null
  extras: ReadingExtras
  interpretJobId: string | null
}

const NONE: Reading = { items: null, extras: NO_EXTRAS, interpretJobId: null }

/**
 * The stored reading of the request, read whatever state the class is in. `useHandoff` reads it
 * only while the class has no version, so a class whose sketch is current needs this one for the
 * card and its questions. A reading that is not stored (404, or 409 `not_ready`) is no reading; a
 * read that brought nothing is the `failure`, since the card, its questions and the named songs may
 * be behind it. `version` (the page's current revision) reads it again once the class has moved on.
 */
export function useReading(classId: string, version: string | null): Reading & { failure: ReadFailure | null; reading: boolean; retry: () => void } {
  const [found, setFound] = useState<Reading>(NONE)
  const [read, setRead] = useState<{ failure: ReadFailure | null; reading: boolean }>({ failure: null, reading: true })
  const [round, setRound] = useState(0)
  const retry = useCallback(() => {
    setRead((was) => ({ ...was, reading: true }))
    setRound((n) => n + 1)
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    getInterpretation(classId, abort.signal).then(
      (stored) => {
        if (abort.signal.aborted) return
        setFound({ items: stored.items, extras: stored.extras, interpretJobId: stored.interpretJobId })
        setRead({ failure: null, reading: false })
      },
      (error: unknown) => {
        if (abort.signal.aborted) return
        const none = error instanceof ApiError && (error.status === 404 || error.reason === 'not_ready')
        setRead({ failure: none ? null : failureOf(error), reading: false })
      },
    )
    return () => {
      abort.abort()
    }
  }, [classId, version, round])
  return { ...found, ...read, retry }
}
