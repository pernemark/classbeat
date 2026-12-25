import type { FillState } from '../../api/composerState'
import type { CatalogueKey } from '../../i18n/en'

/**
 * What the class page says when a sketch has no songs because the work on them ended (#1665). Pure. It says
 * "stopped" only where the server says so, and names the list that is gone. An older server cannot tell a
 * stop from a failed swap: then only what is true of both is said.
 */
export function endedSongsKey(fill: FillState | null): CatalogueKey | null {
  if (fill === null || fill.failure === null) return null
  const { ended, failure } = fill
  if (ended === null) return failure === 'cancelled' ? 'cw.fill.none' : failure === 'expired' ? 'cw.fill.expired' : 'cw.fill.failed'
  if (ended.how === 'expired') return 'cw.fill.expired'
  if (ended.how === 'discarded') return 'cw.fill.discarded'
  if (ended.work === 'fill') return ended.how === 'stopped' ? 'cw.fill.stopped' : 'cw.fill.failed'
  if (ended.work === 'swap') return ended.how === 'stopped' ? 'cw.fill.swapStopped' : 'cw.fill.swapFailed'
  return ended.how === 'stopped' ? 'cw.fill.changeStopped' : 'cw.fill.changeFailed'
}
