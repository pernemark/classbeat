import type { FillState } from '../../api/composerState'
import type { CatalogueKey } from '../../i18n/en'

/**
 * What the class page says when a sketch has no songs because the work on them ended (#1665). Pure. It says
 * "stopped" only where the server says so, and names the list that is gone. An older server cannot tell a
 * stop from a failed swap: then only what is true of both is said. The list of a swap or a change has spent one
 * of the class's changes once it is stored (ADR 0038 section 9), so nothing is said of what was used up there.
 */
export function endedSongsKey(fill: FillState | null): CatalogueKey | null {
  if (fill === null || fill.failure === null) return null
  const { ended, failure } = fill
  if (ended === null) return failure === 'cancelled' ? 'cw.fill.none' : failure === 'expired' ? 'cw.fill.expired' : 'cw.fill.failed'
  if (ended.how === 'expired') return ended.work === 'fill' ? 'cw.fill.expired' : 'cw.fill.expiredReplacement'
  if (ended.how === 'discarded') return ended.work === 'fill' ? 'cw.fill.discarded' : 'cw.fill.discardedReplacement'
  if (ended.work === 'fill') return ended.how === 'stopped' ? 'cw.fill.stopped' : 'cw.fill.failed'
  if (ended.work === 'swap') return ended.how === 'stopped' ? 'cw.fill.swapStopped' : 'cw.fill.swapFailed'
  return ended.how === 'stopped' ? 'cw.fill.changeStopped' : 'cw.fill.changeFailed'
}
