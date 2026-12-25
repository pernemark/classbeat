import type { CatalogueKey } from '../../i18n/en'

/** Why the message box cannot send now, or null (ADR 0038 sections 2 and 8). Pure. */
export function chatBlocked(p: {
  paused: boolean
  /** `composer_flow` could not be read. */
  unchecked: boolean
  hasVersion: boolean
  messagePending: boolean
  canChange: boolean
}): CatalogueKey | null {
  if (p.paused) return 'cw.paused'
  if (p.unchecked) return 'cw.approve.checkFailed'
  if (!p.hasVersion) return 'cw.chat.noVersion'
  if (p.messagePending) return 'cw.chat.messagePending'
  return p.canChange ? null : 'class.chat.unavailable'
}
