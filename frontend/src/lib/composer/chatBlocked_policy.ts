import type { ComposerFlag } from '../../hooks/composer/useComposerFlag'
import type { CatalogueKey } from '../../i18n/en'

/** Why the message box cannot send now, or null (ADR 0038 sections 2 and 8). Pure. */
export function chatBlocked(p: {
  flag: Exclude<ComposerFlag, 'loading'>
  hasVersion: boolean
  messagePending: boolean
  canChange: boolean
}): CatalogueKey | null {
  if (p.flag === 'off') return 'cw.paused'
  if (p.flag === 'unknown') return 'cw.approve.checkFailed'
  if (p.flag === 'uncovered') return 'cw.uncovered'
  if (!p.hasVersion) return 'cw.chat.noVersion'
  if (p.messagePending) return 'cw.chat.messagePending'
  return p.canChange ? null : 'class.chat.unavailable'
}
