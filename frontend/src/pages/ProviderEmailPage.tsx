import { useState, type FormEvent } from 'react'
import { getPendingSignup, submitPendingEmail } from '../api/auth'
import { providerName } from '../api/messages'
import { useT } from '../i18n/I18n'
import { Field, Notice } from '../components/forms'
import { UnknownNotice } from '../components/UnknownNotice'
import { AuthCard as Card } from '../components/auth/AuthCard'
import { useCaptcha } from '../components/auth/Turnstile'
import { Link } from '../router/Router'
import { Button } from '../components/ui/button'
import { useRead } from '../hooks/useRead'
import { useWrite } from '../hooks/useWrite'
import { ReadFailed } from '../components/ReadFailed'
import { Loading } from '../components/Loading'

/**
 * The hand-off for a provider sign-in whose email is missing or unverified (ADR 0003 section
 * 5). Only an address is sent; the provider identity stays on the server, tied to this browser.
 */
export function ProviderEmailPage() {
  const t = useT()
  const read = useRead(getPendingSignup)
  const pending = read.data
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  // Not to be sent again: the first address stays, and a repeat sends no mail (`auth/oauth_handoff.py`). Nor
  // may the page ask whether one is still waited for: the answer differs for an address that has an account.
  const write = useWrite()
  const captcha = useCaptcha('signup_email')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!captcha.ready) return
    const captchaToken = captcha.token
    void write.send((listener) => submitPendingEmail(email.trim(), captchaToken, listener), {
      done: () => {
        setSentTo(email.trim())
      },
      spent: () => {
        // The token was sent, so it is spent whatever the answer: the check runs again.
        if (captchaToken !== null) captcha.reset()
      },
    })
  }

  if (pending === undefined) {
    return (
      <Card title={t('providerEmail.loadingTitle')}>
        {read.failure === null ? (
          <Loading />
        ) : (
          <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} />
        )}
      </Card>
    )
  }

  if (sentTo !== null) {
    return (
      <Card title={t('auth.checkInbox')}>
        <Notice kind="success">{t('providerEmail.sent', { email: sentTo })}</Notice>
        <p>{t('providerEmail.mistyped')}</p>
        <p className="card__links">
          <Link to="/signin">{t('providerEmail.again')}</Link>
        </p>
      </Card>
    )
  }

  if (!pending.pending || !pending.awaitingEmail) {
    return (
      <Card title={t('providerEmail.nothingTitle')}>
        <Notice kind="info">{t('providerEmail.nothing')}</Notice>
        <p className="card__links">
          <Link to="/signin">{t('auth.backToSignIn')}</Link>
        </p>
      </Card>
    )
  }

  const name = pending.provider === null ? t('providerEmail.yourProvider') : providerName(pending.provider)
  if (write.unknown) {
    return (
      <Card title={t('providerEmail.title')}>
        <UnknownNotice actions={<Link to="/signin">{t('providerEmail.again')}</Link>}>
          {[t('unknown.providerEmail', { provider: name })]}
        </UnknownNotice>
      </Card>
    )
  }
  return (
    <Card title={t('providerEmail.title')}>
      <p>{t('providerEmail.intro', { provider: name })}</p>
      {write.error ? <Notice kind="error">{write.error}</Notice> : null}
      <form onSubmit={submit}>
        <Field
          label={t('common.email')}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
          }}
          required
        />
        {captcha.element}
        <Button
          type="submit"
          disabled={write.busy || !captcha.ready}
          aria-describedby={captcha.describedBy}
        >
          {t('providerEmail.submit')}
        </Button>
      </form>
    </Card>
  )
}
