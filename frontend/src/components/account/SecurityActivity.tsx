import { useState } from 'react'
import { listActivity, type ActivityEvent, type ActivityKind } from '../../api/activity'
import { providerName } from '../../api/messages'
import type { CatalogueKey } from '../../i18n/en'
import { dateTime } from '../../i18n/format'
import { useT } from '../../i18n/I18n'
import { Section } from '../forms'
import { Button } from '../ui/button'
import { ReadFailed } from '../ReadFailed'
import { failureOf, type ReadFailure } from '../../lib/readState'
import { useRead } from '../../hooks/useRead'
import { Loading } from '../Loading'

const LABELS: Record<ActivityKind, CatalogueKey> = {
  sign_in: 'activity.kind.sign_in',
  sign_in_failed: 'activity.kind.sign_in_failed',
  sign_out: 'activity.kind.sign_out',
  sign_out_all: 'activity.kind.sign_out_all',
  reauth: 'activity.kind.reauth',
  reauth_failed: 'activity.kind.reauth_failed',
  signup_confirmed: 'activity.kind.signup_confirmed',
  password_changed: 'activity.kind.password_changed',
  password_reset: 'activity.kind.password_reset',
  email_change_requested: 'activity.kind.email_change_requested',
  email_changed: 'activity.kind.email_changed',
  email_reverted: 'activity.kind.email_reverted',
  identity_linked: 'activity.kind.identity_linked',
  identity_unlinked: 'activity.kind.identity_unlinked',
  totp_enrolled: 'activity.kind.totp_enrolled',
  totp_replaced: 'activity.kind.totp_replaced',
  totp_removed: 'activity.kind.totp_removed',
  recovery_codes_regenerated: 'activity.kind.recovery_codes_regenerated',
  mfa_failed: 'activity.kind.mfa_failed',
  mfa_reset: 'activity.kind.mfa_reset',
  session_location_changed: 'activity.kind.session_location_changed',
  passkey_added: 'activity.kind.passkey_added',
  passkey_renamed: 'activity.kind.passkey_renamed',
  passkey_removed: 'activity.kind.passkey_removed',
  passkey_counter_regressed: 'activity.kind.passkey_counter_regressed',
}

/** The kinds that can name the provider they used (`{provider}` in the text). */
const WITH_PROVIDER: Partial<Record<ActivityKind, CatalogueKey>> = {
  sign_in: 'activity.kind.sign_in.provider',
  reauth: 'activity.kind.reauth.provider',
  reauth_failed: 'activity.kind.reauth_failed.provider',
  identity_linked: 'activity.kind.identity_linked.provider',
}

/** The kinds a passkey can cause (`method: passkey`, ADR 0019). */
const WITH_PASSKEY: Partial<Record<ActivityKind, CatalogueKey>> = {
  sign_in: 'activity.kind.sign_in.passkey',
  sign_in_failed: 'activity.kind.sign_in_failed.passkey',
  reauth: 'activity.kind.reauth.passkey',
  reauth_failed: 'activity.kind.reauth_failed.passkey',
}

function useLabel() {
  const t = useT()
  return (event: ActivityEvent): string => {
    const withPasskey = WITH_PASSKEY[event.kind]
    if (event.passkey && withPasskey !== undefined) return t(withPasskey)
    const withProvider = WITH_PROVIDER[event.kind]
    if (event.provider !== null && withProvider !== undefined) {
      return t(withProvider, { provider: providerName(event.provider) })
    }
    if (event.kind === 'sign_out' && event.otherSession) return t('activity.kind.sign_out.other')
    return t(LABELS[event.kind])
  }
}

/**
 * Security activity (ADR 0003 amendment of 2026-11-07, #678): the user's own sign-ins,
 * sign-outs and security changes of the last 30 days, newest first, with the address each came
 * from (as the data export holds it). "Show older" loads the next page.
 */
export function SecurityActivity() {
  const t = useT()
  const label = useLabel()
  const first = useRead((signal) => listActivity(null, signal))
  // The pages asked for with "Show more", after the first one.
  const [extra, setExtra] = useState<{ events: ActivityEvent[]; next: string | null } | null>(null)
  const [moreFailure, setMoreFailure] = useState<ReadFailure | null>(null)
  const [loading, setLoading] = useState(false)
  const events = first.data === undefined ? null : [...first.data.events, ...(extra?.events ?? [])]
  const next = first.data === undefined ? null : extra === null ? first.data.nextBefore : extra.next

  const more = () => {
    if (next === null) return
    setLoading(true)
    listActivity(next).then(
      (page) => {
        setExtra((shown) => ({ events: [...(shown?.events ?? []), ...page.events], next: page.nextBefore }))
        setMoreFailure(null)
        setLoading(false)
      },
      (error: unknown) => {
        setMoreFailure(failureOf(error))
        setLoading(false)
      },
    )
  }

  return (
    <Section title={t('activity.title')}>
      <p className="text-muted">{t('activity.intro')}</p>
      {events === null && first.failure !== null ? (
        <ReadFailed failure={first.failure} reading={first.reading} onRetry={first.retry} message={t('activity.loadFailed')} />
      ) : null}
      {events === null && first.failure === null ? <Loading /> : null}
      {events !== null && events.length === 0 ? <p>{t('activity.empty')}</p> : null}
      {events !== null && events.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="security-activity">
          {events.map((event) => (
            <li key={event.id} className="min-w-0 break-words">
              {label(event)}
              <span className="block text-muted">
                {dateTime(event.at)}
                {event.ip !== null ? ` · ${t('activity.from', { ip: event.ip })}` : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {next !== null && moreFailure !== null ? (
        <ReadFailed failure={moreFailure} reading={loading} onRetry={more} message={t('activity.loadFailed')} />
      ) : null}
      {next !== null && moreFailure === null ? (
        <p>
          <Button variant="secondary" disabled={loading} onClick={more}>
            {t('activity.more')}
          </Button>
        </p>
      ) : null}
    </Section>
  )
}
