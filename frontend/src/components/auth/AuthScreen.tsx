import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { SignIn } from '../../auth/useSignIn'
import { getOAuthProviders, startOAuth } from '../../api/auth'
import { providerName } from '../../api/messages'
import { Trans, useT } from '../../i18n/I18n'
import { goToProvider } from '../../lib/navigation'
import { Link } from '../../router/Router'
import { Field, Notice, useAction } from '../forms'
import { AuthCard } from './AuthCard'
import { AuthSplit } from './AuthSplit'
import { PasskeySignIn } from './PasskeySignIn'
import { ProviderButton } from './ProviderButton'
import { useCaptcha } from './Turnstile'
import { Button } from '../ui/button'
import { useRead } from '../../hooks/useRead'
import { ReadFailed } from '../ReadFailed'

export type AuthMode = 'signin' | 'signup'

interface Props {
  mode: AuthMode
  returnTo: string | null
  /** An error from a provider round trip (the `?oauth=` code), shown above the form. */
  notice?: string | null
  /** A link shown right under the notice (sign-in's "Create an account" for `no_account`). */
  noticeLink?: { to: string; text: string } | null
  /**
   * Passkey sign-in (ADR 0019 section 5): given only on the sign-in page, where the flag is on and
   * the browser has WebAuthn. Adds the button, and the `webauthn` autofill token to the email field.
   */
  passkeySignIn?: SignIn | null
  /** Sign-up while sign-up is invite-only (ADR 0033): where the "Request an invite" link goes. */
  inviteRequestTo?: string | null
  /** Takes that link's place when it is not known whether sign-up is invite-only. */
  inviteUnread?: ReactNode
  /** The email and password path. The page owns it, so it knows what to say when no answer comes. */
  form: { busy: boolean; error: string | null; clear: () => void }
  unknown?: ReactNode
  /** `spent`: call it once the captcha token was sent and did not end in success; the check runs again. */
  onSubmit: (
    values: { email: string; password: string; invite: string; captchaToken: string | null },
    spent: () => void,
  ) => void
}

const COPY = {
  signin: {
    title: 'auth.signIn',
    eyebrow: 'auth.eyebrow.signin',
    submit: 'auth.signIn',
    autoComplete: 'current-password',
    swap: { to: '/signup', text: 'auth.newHere' },
  },
  signup: {
    title: 'auth.createAccount',
    eyebrow: 'auth.eyebrow.signup',
    submit: 'auth.createAccountSubmit',
    autoComplete: 'new-password',
    swap: { to: '/signin', text: 'auth.haveAccountSignIn' },
  },
} as const satisfies Record<AuthMode, unknown>

/**
 * One screen for Sign in and Sign up: the visible providers on top, an OR divider, email and
 * password, one primary button and a short legal line. The providers shown are the ones the
 * server lists (`oauth_visible_providers`); none listed means no buttons and no divider.
 * Sign up carries the beta invite code once, for both ways of creating the account.
 */
export function AuthScreen({ mode, returnTo, notice, noticeLink, passkeySignIn = null, inviteRequestTo, inviteUnread = null, form, unknown = null, onSubmit }: Props) {
  const t = useT()
  const copy = COPY[mode]
  const offer = useRead(getOAuthProviders)
  const providers = offer.data ?? []
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [invite, setInvite] = useState('')
  // Sign-up only: a provider was chosen with the invite field empty (#617). Nothing is sent.
  const [inviteMissing, setInviteMissing] = useState(false)
  const inviteRef = useRef<HTMLInputElement>(null)
  // Going to a provider only prepares the round trip: with no answer it is given up and may be repeated.
  const leaving = useAction()
  const busy = form.busy || leaving.busy
  // ADR 0025 section 1: the email and password form waits for the check; the provider buttons do not.
  const captcha = useCaptcha(mode)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!captcha.ready) return
    const captchaToken = captcha.token
    leaving.clear()
    onSubmit({ email, password, invite, captchaToken }, () => {
      // The token was sent, so it is spent whatever the answer: the check runs again.
      if (captchaToken !== null) captcha.reset()
    })
  }

  const start = (provider: string) => {
    form.clear()
    const inviteCode = mode === 'signup' ? invite.trim() : ''
    if (mode === 'signup' && inviteCode === '') {
      // A provider sign-up needs the invite in the flow: stay on the page and say so.
      leaving.clear()
      setInviteMissing(true)
      inviteRef.current?.focus()
      return
    }
    setInviteMissing(false)
    void leaving.run(async () => {
      // Sign-in never creates an account and sends no invite; sign-up carries the invite.
      const url = await startOAuth(provider, mode === 'signup' ? 'sign_up' : 'sign_in', {
        inviteCode,
        returnTo: returnTo ?? undefined,
      })
      goToProvider(url)
    })
  }

  return (
    <AuthSplit>
      <AuthCard title={t(copy.title)} eyebrow={t(copy.eyebrow)}>
        {mode === 'signup' ? <p className="auth__lead">{t('auth.inviteLead')}</p> : null}
        {notice ? <Notice kind="error">{notice}</Notice> : null}
        {notice && noticeLink ? (
          <p className="card__links">
            <Link to={noticeLink.to}>{noticeLink.text}</Link>
          </p>
        ) : null}
        {inviteMissing ? <Notice kind="error">{t('auth.inviteFirst')}</Notice> : null}
        {form.error ? <Notice kind="error">{form.error}</Notice> : null}
        {leaving.error ? <Notice kind="error">{leaving.error}</Notice> : null}
        {unknown}
        {mode === 'signup' ? (
          <Field
            ref={inviteRef}
            label={t('auth.inviteCode')}
            autoComplete="off"
            value={invite}
            required
            aria-invalid={inviteMissing ? true : undefined}
            onChange={(e) => {
              setInvite(e.target.value)
              if (e.target.value.trim() !== '') setInviteMissing(false)
            }}
          />
        ) : null}
        {mode === 'signup' && inviteRequestTo ? (
          <p className="card__links">
            <Link to={inviteRequestTo}>{t('inviteRequest.link')}</Link>
          </p>
        ) : null}
        {providers.length > 0 || passkeySignIn ? (
          <>
            <div className="auth__social">
              {passkeySignIn ? <PasskeySignIn signIn={passkeySignIn} /> : null}
              {providers.map((provider) => (
                <ProviderButton
                  key={provider}
                  provider={provider}
                  disabled={busy}
                  onClick={() => {
                    start(provider)
                  }}
                >
                  {t('auth.continueWith', { provider: providerName(provider) })}
                </ProviderButton>
              ))}
            </div>
            <p className="auth__divider">
              <span>{t('auth.or')}</span>
            </p>
          </>
        ) : null}
        {/* Always here: it takes the focus when what it said goes away (`ReadFailed`). */}
        <div className="flex flex-col gap-4 [&:not(:empty)]:mb-4">
          {mode === 'signup' ? inviteUnread : null}
          {offer.data === undefined && offer.failure !== null ? (
            <ReadFailed failure={offer.failure} reading={offer.reading} onRetry={offer.retry} message={t('auth.providersFailed')} />
          ) : null}
        </div>
        <form onSubmit={submit}>
          <Field
            label={t('common.email')}
            type="email"
            autoComplete={mode === 'signin' ? (passkeySignIn ? 'username webauthn' : 'username') : 'email'}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
            }}
            required
          />
          <Field
            label={t('common.password')}
            type="password"
            autoComplete={copy.autoComplete}
            hint={mode === 'signup' ? t('auth.passwordHint') : undefined}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
            }}
            required
          />
          {captcha.element}
          <Button className="w-full"
            type="submit"
            disabled={busy || !captcha.ready}
            aria-describedby={captcha.describedBy}
          >
            {t(copy.submit)}
          </Button>
        </form>
        <p className="auth__legal">
          {t('auth.legal')}{' '}
          <Trans
            id="legal.read"
            slots={{
              privacy: <Link to="/privacy">{t('legal.inline.privacy')}</Link>,
              terms: <Link to="/terms">{t('legal.inline.terms')}</Link>,
            }}
          />
        </p>
        <p className="card__links">
          <Link to={copy.swap.to}>{t(copy.swap.text)}</Link>
          {mode === 'signin' ? <Link to="/reset">{t('auth.forgot')}</Link> : null}
        </p>
      </AuthCard>
    </AuthSplit>
  )
}
