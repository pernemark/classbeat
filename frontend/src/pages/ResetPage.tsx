import { useState, type FormEvent } from 'react'
import { ApiError, isUsedLink } from '../api/client'
import { completeReset, requestPasswordReset, resetInfo, type ResetInfo } from '../api/passwordReset'
import { errorMessage, providerName } from '../api/messages'
import { useSession } from '../auth/SessionContext'
import { useT } from '../i18n/I18n'
import { Field, Notice } from '../components/forms'
import { ReadFailed } from '../components/ReadFailed'
import { UnknownNotice } from '../components/UnknownNotice'
import { useRead } from '../hooks/useRead'
import { useWrite } from '../hooks/useWrite'
import { AuthCard as Card } from '../components/auth/AuthCard'
import { useCaptcha } from '../components/auth/Turnstile'
import { Link, useMailToken } from '../router/Router'
import { Button } from '../components/ui/button'

/** `/reset`: ask for a link. `/reset#token=...`: choose a new password. */
export function ResetPage() {
  const token = useMailToken()
  return token === null ? <RequestReset /> : <ChoosePassword token={token} />
}

function RequestReset() {
  const t = useT()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  // Another request only mails another link, and an earlier one keeps working (`auth/reset_routes.py`).
  const write = useWrite({ repeat: true })
  const captcha = useCaptcha('reset')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!captcha.ready) return
    const captchaToken = captcha.token
    void write.send((listener) => requestPasswordReset(email.trim(), captchaToken, listener), {
      done: () => {
        setSent(true)
      },
      spent: () => {
        // The token was sent, so it is spent whatever the answer: the check runs again.
        if (captchaToken !== null) captcha.reset()
      },
    })
  }

  if (sent) {
    return (
      <Card title={t('auth.checkInbox')}>
        <Notice kind="success">{t('reset.sent')}</Notice>
        <p className="card__links">
          <Link to="/signin">{t('auth.backToSignIn')}</Link>
        </p>
      </Card>
    )
  }

  return (
    <Card title={t('reset.title')}>
      <p>{t('reset.intro')}</p>
      {write.error ? <Notice kind="error">{write.error}</Notice> : null}
      {write.unknown ? <UnknownNotice>{[t('unknown.reset.request')]}</UnknownNotice> : null}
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
          {t('reset.send')}
        </Button>
      </form>
      <p className="card__links">
        <Link to="/signin">{t('auth.backToSignIn')}</Link>
      </p>
    </Card>
  )
}

/** What the link's account has, or why the server refused the link: another try cannot change that. */
async function readLink(token: string, signal: AbortSignal): Promise<{ info: ResetInfo } | { refused: string }> {
  try {
    return { info: await resetInfo(token, signal) }
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return { refused: errorMessage(error) }
    throw error
  }
}

function ChoosePassword({ token }: { token: string }) {
  const t = useT()
  const link = useRead((signal) => readLink(token, signal), token)
  const [remove, setRemove] = useState<Set<string>>(new Set())
  const [removePasskeys, setRemovePasskeys] = useState<Set<string>>(new Set())
  const [password, setPassword] = useState('')
  const [done, setDone] = useState(false)
  // One transaction sets the password and uses the link up (`auth/reset_routes.py`): a second try is refused.
  const write = useWrite({ repeat: true })
  const { refresh, ended } = useSession()

  const toggle = (id: string, set: typeof setRemove = setRemove) => {
    set((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const submit = (event: FormEvent, shown: ResetInfo) => {
    event.preventDefault()
    const keep = shown.methods.filter((method) => !remove.has(method.id)).map((method) => method.id)
    // Every passkey the page showed and the user left unticked; the server deletes the rest.
    const keepPasskeys = shown.passkeys.filter((p) => !removePasskeys.has(p.id)).map((p) => p.id)
    void write.send((listener) => completeReset(token, password, keep, keepPasskeys, listener), {
      done: async () => {
        // A reset revokes every session of its account: update the nav without a reload. This browser may be
        // signed in to another one, so a read that brings nothing is said, never taken for signed out.
        setDone(true)
        ended()
        await refresh({ newSession: true })
      },
      stale: () => {
        void refresh()
      },
      describe: (error, doubt) => (doubt && isUsedLink(error) ? t('unknown.reset.used') : errorMessage(error)),
    })
  }

  if (done) {
    return (
      <Card title={t('reset.changedTitle')}>
        <Notice kind="success">{t('reset.changed')}</Notice>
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
  if (link.data === undefined) {
    return (
      <Card title={t('reset.chooseTitle')}>
        {link.failure === null ? (
          <p>{t('reset.checking')}</p>
        ) : (
          <ReadFailed failure={link.failure} reading={link.reading} onRetry={link.retry} />
        )}
      </Card>
    )
  }
  if ('refused' in link.data) {
    return (
      <Card title={t('reset.chooseTitle')}>
        <Notice kind="error">{link.data.refused}</Notice>
        <p className="card__links">
          <Link to="/reset">{t('reset.newLink')}</Link>
        </p>
      </Card>
    )
  }
  const { info } = link.data

  return (
    <Card title={t('reset.chooseTitle')}>
      {write.error ? <Notice kind="error">{write.error}</Notice> : null}
      {write.unknown ? (
        <UnknownNotice>{[t('unknown.reset.change', { button: t('reset.submit') })]}</UnknownNotice>
      ) : null}
      <form
        onSubmit={(event) => {
          submit(event, info)
        }}
      >
        <Field
          label={t('reset.newPassword')}
          type="password"
          autoComplete="new-password"
          hint={t('reset.passwordHint')}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value)
          }}
          required
        />
        {info.methods.length > 0 ? (
          <fieldset className="fieldset">
            <legend>{t('reset.linked')}</legend>
            <p className="field__hint">{t('reset.linkedHint')}</p>
            {info.methods.map((method) => (
              <label key={method.id} className="check">
                <input
                  type="checkbox"
                  checked={remove.has(method.id)}
                  onChange={() => {
                    toggle(method.id)
                  }}
                />
                {t('reset.remove', { provider: providerName(method.provider) })}
              </label>
            ))}
          </fieldset>
        ) : null}
        {info.passkeys.length > 0 ? (
          <fieldset className="fieldset">
            <legend>{t('reset.passkeys')}</legend>
            <p className="field__hint">{t('reset.passkeysHint')}</p>
            {info.passkeys.map((passkey) => (
              <label key={passkey.id} className="check">
                <input
                  type="checkbox"
                  checked={removePasskeys.has(passkey.id)}
                  onChange={() => {
                    toggle(passkey.id, setRemovePasskeys)
                  }}
                />
                {t('reset.removePasskey', { name: passkey.label })}
              </label>
            ))}
          </fieldset>
        ) : null}
        <Button type="submit" disabled={write.busy}>
          {t('reset.submit')}
        </Button>
      </form>
      {write.error || write.unknown ? (
        <p className="card__links">
          <Link to="/signin">{t('auth.signIn')}</Link>
          <Link to="/reset">{t('reset.newLink')}</Link>
        </p>
      ) : null}
    </Card>
  )
}
