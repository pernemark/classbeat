import { useCallback, useState } from 'react'
import type { ClassSummary } from '../api/classes'
import { followArriving, type Arriving } from '../lib/classDesign'

/**
 * The version whose chart takes the placeholder's place (ADR 0013 section 2, amendment of
 * 2026-12-22): `expect` after a watched first design, `revisionId` names it once read, `taken` when
 * its chart is up.
 */
export function useArriving(summary: ClassSummary) {
  const [held, setHeld] = useState<Arriving | null>(null)
  const arriving = followArriving(held, summary)
  if (arriving !== held) setHeld(arriving)
  const expect = (watched: boolean) => {
    setHeld(watched ? { from: summary, revisionId: null } : null)
  }
  const taken = useCallback(() => {
    setHeld(null)
  }, [])
  return { expect, revisionId: arriving?.revisionId ?? null, taken }
}
