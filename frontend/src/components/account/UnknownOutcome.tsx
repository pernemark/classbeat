import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { reloadPage } from '../../lib/reloadPage'
import { Notice } from '../forms'

/** What was asked: two-factor on, off, new recovery codes, or a code or password check. */
export type Change = 'on' | 'off' | 'codes' | 'check'

/** What may be true now, then what to do after the reload. */
const TEXTS: Record<Change, [CatalogueKey, ...CatalogueKey[]]> = {
  on: ['mfa.unknown.on', 'mfa.unknown.onSignIn', 'mfa.unknown.onCodes', 'mfa.unknown.onAgain'],
  off: ['mfa.unknown.off'],
  codes: ['mfa.unknown.codes', 'mfa.unknown.codesStepUp'],
  check: ['mfa.unknown.check'],
}

/**
 * Shown while the answer of a two-factor change is late or after it was lost (`useAccountChange`):
 * what may be true now, and the one way on that works in every case. Only the server knows, and
 * the browser may hold a session that was replaced, so the page is loaded again.
 */
export function UnknownOutcome({ of }: { of: Change }) {
  const t = useT()
  const [first, ...next] = TEXTS[of]
  return (
    <>
      <Notice kind="error">{t(first)}</Notice>
      {next.map((key) => (
        <p key={key}>{t(key)}</p>
      ))}
      <button className="button" type="button" onClick={reloadPage}>
        {t('common.reload')}
      </button>
    </>
  )
}
