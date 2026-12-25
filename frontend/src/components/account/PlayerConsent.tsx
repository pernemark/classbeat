import { useState } from 'react'
import { getPlayerConsent, withdrawPlayerConsent } from '../../api/playerConsent'
import { date } from '../../i18n/format'
import { useT } from '../../i18n/I18n'
import { Notice, Section } from '../forms'
import { Button } from '../ui/button'
import { ReadFailed } from '../ReadFailed'
import { ReadStale } from '../ReadStale'
import { WriteUnknown } from '../WriteUnknown'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useRead } from '../../hooks/useRead'

/**
 * The player's consent on the account page (ADR 0034 sections 1 and 6): when the user allowed
 * classbeat-player to sign them in, and a button to withdraw it. Withdrawing does not disconnect
 * the player; its next sign-in asks again. Shown only while the sign-in provider is on.
 */
export function PlayerConsent() {
  const t = useT()
  const read = useRead(getPlayerConsent)
  const { data: consent, failure, reading, retry, reload, replace } = read
  const [done, setDone] = useState(false)
  const action = useCheckedWrite({ read: getPlayerConsent, show: replace })

  const withdraw = () => {
    setDone(false)
    void action.send(withdrawPlayerConsent, {
      went: (seen) => seen.consentAt === null,
      done: async (_answer, seen) => {
        if (seen === null) await reload()
        setDone(true)
      },
    })
  }

  if (consent === undefined && failure !== null) {
    return (
      <Section title={t('player.consent.title')}>
        <ReadFailed failure={failure} reading={reading} onRetry={retry} />
      </Section>
    )
  }
  if (consent === undefined || !consent.enabled) return null
  return (
    <Section title={t('player.consent.title')}>
      <p data-testid="player-consent">
        {consent.consentAt !== null
          ? t('player.consent.given', { date: date(consent.consentAt) })
          : t('player.consent.none')}
      </p>
      <ReadStale read={read} />
      <WriteUnknown write={action}>
        {done ? <Notice kind="success">{t('player.consent.withdrawn')}</Notice> : null}
      </WriteUnknown>
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      {consent.consentAt !== null ? (
        <>
          <p className="text-muted">{t('player.consent.help')}</p>
          <p>
            <Button variant="secondary" disabled={action.busy} onClick={withdraw}>
              {t('player.consent.withdraw')}
            </Button>
          </p>
        </>
      ) : null}
    </Section>
  )
}
