import { useState, type FormEvent } from 'react'
import { confirmSignUp } from '../api/auth'
import { isUsedLink } from '../api/client'
import { errorMessage } from '../api/messages'
import { useT } from '../i18n/I18n'
import { Field, Notice } from '../components/forms'
import { UnknownNotice } from '../components/UnknownNotice'
import { useWrite } from '../hooks/useWrite'
import { AuthCard as Card } from '../components/auth/AuthCard'
import { Link, useMailToken } from '../router/Router'
import { Button } from '../components/ui/button'

/**
 * The page behind the sign-up confirmation mail (`/signup/confirm#token=...`). The token is
 * read from the fragment and removed from the address bar. Confirming never signs the browser
 * in (ADR 0003 section 4): the user signs in afterwards.
 */
export function SignUpConfirmPage() {
  const t = useT()
  const token = useMailToken()
  const [password, setPassword] = useState('')
  const [done, setDone] = useState(false)
  // One transaction makes the account and uses the link up (`auth/signup_routes.py`): a second try is refused.
  const write = useWrite({ repeat: true })

  if (token === null) {
    return (
      <Card title={t('confirm.title')}>
        <Notice kind="error">
          {t('confirm.noLink')}
        </Notice>
        <p className="card__links">
          <Link to="/signup">{t('auth.createAccount')}</Link>
        </p>
      </Card>
    )
  }

  if (done) {
    return (
      <Card title={t('confirm.doneTitle')}>
        <Notice kind="success">{t('confirm.done')}</Notice>
        <p>
          <Button asChild>
            <Link to="/signin">
              {t('auth.signIn')}
            </Link>
          </Button>
        </p>
      </Card>
    )
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    // A provider sign-up has no password: the server then checks the browser instead.
    void write.send((listener) => confirmSignUp(token, password === '' ? null : password, listener), {
      done: () => {
        setDone(true)
      },
      describe: (error, doubt) => (doubt && isUsedLink(error) ? t('unknown.confirm.used') : errorMessage(error)),
    })
  }

  return (
    <Card title={t('confirm.title')}>
      <p>
        {t('confirm.intro')}
      </p>
      {write.error ? <Notice kind="error">{write.error}</Notice> : null}
      {write.unknown ? <UnknownNotice>{[t('unknown.confirm', { button: t('confirm.submit') })]}</UnknownNotice> : null}
      {write.unknown || write.error ? (
        <p className="card__links">
          <Link to="/signin">{t('auth.signIn')}</Link>
        </p>
      ) : null}
      <form onSubmit={submit}>
        <Field
          label={t('common.password')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value)
          }}
        />
        <Button type="submit" disabled={write.busy}>
          {t('confirm.submit')}
        </Button>
      </form>
      <p className="card__links">
        <Link to="/signin">{t('auth.signIn')}</Link>
      </p>
    </Card>
  )
}
