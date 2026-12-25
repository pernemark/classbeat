import { useState } from 'react'
import { revertEmailChange } from '../api/auth'
import { ApiError, isUsedLink } from '../api/client'
import { errorMessage } from '../api/messages'
import { useSession } from '../auth/SessionContext'
import { useT } from '../i18n/I18n'
import { Notice } from '../components/forms'
import { UnknownNotice } from '../components/UnknownNotice'
import { useWrite } from '../hooks/useWrite'
import { AuthCard as Card } from '../components/auth/AuthCard'
import { Link, useMailToken } from '../router/Router'
import { Button } from '../components/ui/button'

/**
 * `/email-revert#token=...` from the notice to the old address (#1265). Public: no session is
 * needed and none is made. Opening the link changes nothing; only the button posts the token.
 * A success signs everyone out of the account (this browser too, if it was signed in to it), so
 * the session is refetched.
 */
export function EmailRevertPage() {
  const t = useT()
  const token = useMailToken()
  const { refresh, ended } = useSession()
  const [done, setDone] = useState(false)
  // The change and the link go in one transaction (`auth/email_revert.py`): a second try is refused.
  const write = useWrite({ repeat: true })

  if (token === null) {
    return (
      <Card title={t('emailRevert.title')}>
        <Notice kind="error">{t('emailRevert.noLink')}</Notice>
      </Card>
    )
  }
  if (done) {
    return (
      <Card title={t('emailRevert.doneTitle')}>
        <Notice kind="success">{t('emailRevert.done')}</Notice>
        <p>
          <Button asChild>
            <Link to="/signin">{t('emailRevert.signIn')}</Link>
          </Button>
        </p>
      </Card>
    )
  }

  const revert = () => {
    void write.send((listener) => revertEmailChange(token, listener), {
      done: async () => {
        setDone(true)
        ended() // every session of the account was revoked; only the read says whether this one was another's
        await refresh({ newSession: true })
      },
      stale: () => {
        void refresh()
      },
      describe: (caught, doubt) => {
        if (doubt && isUsedLink(caught)) return t('unknown.emailRevert.used')
        return caught instanceof ApiError && caught.reason === 'email_taken' ? t('emailRevert.taken') : errorMessage(caught)
      },
    })
  }
  return (
    <Card title={t('emailRevert.title')}>
      <p>{t('emailRevert.intro')}</p>
      {write.error ? <Notice kind="error">{write.error}</Notice> : null}
      {write.unknown ? (
        <UnknownNotice>{[t('unknown.emailRevert', { button: t('emailRevert.confirm') })]}</UnknownNotice>
      ) : null}
      <Button type="button" disabled={write.busy} onClick={revert}>
        {t('emailRevert.confirm')}
      </Button>
    </Card>
  )
}
