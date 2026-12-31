import { useRef, useState } from 'react'
import { confirmEmailChange, type SessionUser } from '../api/auth'
import { isUsedLink } from '../api/client'
import { errorMessage } from '../api/messages'
import { useSession } from '../auth/SessionContext'
import { useSessionLook } from '../auth/useSessionLook'
import { useT } from '../i18n/I18n'
import { Notice } from '../components/forms'
import { UnknownNotice } from '../components/UnknownNotice'
import { useWrite } from '../hooks/useWrite'
import { AuthCard as Card } from '../components/auth/AuthCard'
import { Link, useMailToken } from '../router/Router'
import { Button } from '../components/ui/button'
import { Loading } from '../components/Loading'

/**
 * `/email-change#token=...` from the mail to the new address. Needs a signed-in session of the
 * account that asked; the link alone changes nothing and signs nobody in.
 */
export function EmailChangePage() {
  const t = useT()
  const token = useMailToken()
  const { status, session, refresh } = useSession()
  const [changed, setChanged] = useState<string | null>(null)
  // One transaction moves the address and uses the link up (`auth/email_routes.py`), so a second try is refused.
  // The session shows the address of its account, so with no answer the page looks there first.
  const write = useWrite({ repeat: true })
  const { verdict, look, forget } = useSessionLook<'not'>()
  /** The account as it was when the link was used. */
  const askedBy = useRef<SessionUser | null>(null)

  if (token === null) {
    return (
      <Card title={t('emailChange.title')}>
        <Notice kind="error">{t('emailChange.noLink')}</Notice>
      </Card>
    )
  }
  if (changed !== null) {
    return (
      <Card title={t('emailChange.changedTitle')}>
        <Notice kind="success">{t('emailChange.changed', { email: changed })}</Notice>
        <p>
          <Button asChild>
            <Link to="/account">
              {t('emailChange.back')}
            </Link>
          </Button>
        </p>
      </Card>
    )
  }
  if (status === 'loading') {
    return (
      <Card title={t('emailChange.title')}>
        <Loading />
      </Card>
    )
  }
  if (status === 'error') {
    // Not known whether anyone is signed in; the frame offers the retry (`SessionUnread`).
    return (
      <Card title={t('emailChange.title')}>
        <p>{t('shell.requireAuth.errorTryAgain')}</p>
      </Card>
    )
  }
  if (!session?.authenticated) {
    return (
      <Card title={t('emailChange.title')}>
        <Notice kind="info">
          {t('emailChange.signInFirst')}
        </Notice>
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

  const email = session.user?.email ?? ''
  const find = () => {
    void look((seen) => {
      const asked = askedBy.current
      if (seen.user === null || seen.user.id !== asked?.id) return null // signed out, or as someone else now
      if (seen.user.email === asked.email) return 'not'
      setChanged(seen.user.email)
      return null
    })
  }
  const confirm = () => {
    askedBy.current = session.user
    void write
      .send((listener) => confirmEmailChange(token, listener), {
        done: async (now) => {
          forget()
          setChanged(now)
          await refresh()
        },
        stale: () => {
          void refresh()
        },
        unknown: find,
        describe: (error, doubt) => (doubt && isUsedLink(error) ? t('unknown.emailChange.used') : errorMessage(error)),
      })
      .then((sent) => {
        if (sent === 'refused') forget()
      })
  }
  const check = t('unknown.check')
  const button = t('emailChange.confirm')
  const looking = verdict === 'checking' || verdict === 'unread'
  return (
    <Card title={t('emailChange.title')}>
      <p>{t('emailChange.confirmIntro', { email })}</p>
      {write.error ? <Notice kind="error">{write.error}</Notice> : null}
      {write.unknown && verdict === 'checking' ? (
        <UnknownNotice checking>{[t('unknown.emailChange.checking')]}</UnknownNotice>
      ) : null}
      {write.unknown && verdict === 'not' ? (
        <UnknownNotice>{[t('unknown.emailChange.not', { email, button })]}</UnknownNotice>
      ) : null}
      {write.unknown && verdict === 'unread' ? (
        <UnknownNotice actions={<Button variant="secondary" onClick={find}>{check}</Button>}>
          {[t('unknown.emailChange.unread', { check })]}
        </UnknownNotice>
      ) : null}
      <Button type="button" disabled={write.busy || looking} onClick={confirm}>
        {button}
      </Button>
    </Card>
  )
}
