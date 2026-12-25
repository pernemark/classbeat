import { useState } from 'react'
import { signUp } from '../api/auth'
import { getSignupMode } from '../api/inviteRequest'
import { oauthOutcomeMessage } from '../api/messages'
import { Notice } from '../components/forms'
import { UnknownNotice } from '../components/UnknownNotice'
import { useT } from '../i18n/I18n'
import { AuthCard as Card } from '../components/auth/AuthCard'
import { AuthScreen } from '../components/auth/AuthScreen'
import { InviteRequestForm } from '../components/auth/InviteRequestForm'
import { ReadFailed } from '../components/ReadFailed'
import { useRead } from '../hooks/useRead'
import { useWrite } from '../hooks/useWrite'
import { returnToWords } from '../lib/waitingWords'
import { Link, safeReturnTo, useQuery } from '../router/Router'

export function SignUpPage() {
  const t = useT()
  const [sent, setSent] = useState(false)
  // Another request only sends another mail (`auth/signup_routes.py`), so the form may be sent again.
  const write = useWrite({ repeat: true })
  const query = useQuery()
  // A provider sign-up that failed comes back here (#617), e.g. an invite used up meanwhile.
  const outcome = query.get('oauth')
  // ADR 0033: "Request an invite" exists only while sign-up is invite-only. A mode that could not be
  // read offers another try where the request would be: a visitor with no invite has no other way in.
  const mode = useRead(getSignupMode)
  const invitesOnly = mode.data === 'invite'
  const unread =
    mode.data === undefined && mode.failure !== null ? (
      <ReadFailed failure={mode.failure} reading={mode.reading} onRetry={mode.retry} message={t('signup.modeFailed')} />
    ) : null
  const wantsRequest = query.get('request') === 'invite'

  if (sent) {
    return (
      <Card title={t('auth.checkInbox')}>
        <Notice kind="success">{t('signup.sent')}</Notice>
        <p className="card__links">
          <Link to="/signin">{t('auth.backToSignIn')}</Link>
        </p>
      </Card>
    )
  }

  if (wantsRequest && mode.data === undefined) {
    return unread === null ? null : (
      <Card title={t('inviteRequest.title')}>
        {unread}
        <p className="card__links">
          <Link to="/signup">{t('inviteRequest.back')}</Link>
        </p>
      </Card>
    )
  }
  if (wantsRequest && invitesOnly) return <InviteRequestForm />

  return (
    <AuthScreen
      mode="signup"
      inviteRequestTo={invitesOnly ? '/signup?request=invite' : null}
      inviteUnread={unread}
      returnTo={returnToWords(safeReturnTo(query.get('return_to')))}
      notice={outcome ? oauthOutcomeMessage(outcome) : null}
      form={write}
      unknown={write.unknown ? <UnknownNotice>{[t('unknown.signUp')]}</UnknownNotice> : null}
      onSubmit={({ email, password, invite, captchaToken }, spent) => {
        void write.send((listener) => signUp({ email, password, inviteCode: invite.trim(), captchaToken }, listener), {
          done: () => {
            setSent(true)
          },
          spent,
        })
      }}
    />
  )
}
