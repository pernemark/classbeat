import { useState } from 'react'
import { ApiError } from '../api/client'
import type { Listener } from '../api/deadline'
import { REQUEST_EXPIRED, answerPlayerConsent } from '../api/playerConsent'
import { useGuard } from '../auth/prompts'
import { useSession } from '../auth/SessionContext'
import { AuthCard as Card } from '../components/auth/AuthCard'
import { Notice } from '../components/forms'
import { UnknownNotice } from '../components/UnknownNotice'
import { useWrite } from '../hooks/useWrite'
import { useT } from '../i18n/I18n'
import { goToProvider } from '../lib/navigation'
import { Link, useQuery } from '../router/Router'
import { Button } from '../components/ui/button'
import { Loading } from '../components/Loading'

// `/player-consent?r=...`: the provider's consent page (ADR 0034 section 1). The server sends a
// signed-in browser here the first time classbeat-player asks to sign it in, and when a
// `prompt=login` request still needs a re-authentication or step-up: the guard asks for it and
// the answer is sent again. Allow or Cancel both end in a full load of the player's address.

const REQUEST_ID = /^[0-9a-f-]{36}$/

function Consent({ requestId }: { requestId: string }) {
  const t = useT()
  const guard = useGuard()
  const { session } = useSession()
  // Not to be sent again: the request is taken once (`auth/oidc/request_store.py`), so a repeat says "expired".
  const write = useWrite()
  const [leaving, setLeaving] = useState(false)
  const [expired, setExpired] = useState(false)

  const answer = (allow: boolean) => {
    const ask = async (listener: Listener): Promise<string | null> => {
      try {
        const text = allow ? 'playerConsent.title' : 'guard.do.playerDeny'
        return await guard({ text }, (mine) => answerPlayerConsent(requestId, allow, mine), listener)
      } catch (caught) {
        if (caught instanceof ApiError && caught.reason === REQUEST_EXPIRED) return null
        throw caught
      }
    }
    void write.send(ask, {
      done: (target) => {
        if (target === null) {
          setExpired(true)
          return
        }
        goToProvider(target) // http(s) only: throws before leaving for any other scheme
        setLeaving(true)
      },
    })
  }

  if (expired) return <Notice kind="error">{t('playerConsent.expired')}</Notice>
  if (leaving) return <p>{t('playerConsent.leaving')}</p>
  return (
    <>
      <p>{t('playerConsent.intro', { email: session?.user?.email ?? '' })}</p>
      {write.error ? <Notice kind="error">{write.error}</Notice> : null}
      {write.unknown ? <UnknownNotice>{[t('unknown.consent')]}</UnknownNotice> : null}
      <p className="flex flex-wrap gap-3">
        <Button type="button" disabled={write.busy} onClick={() => { answer(true) }}>
          {t('playerConsent.allow')}
        </Button>
        <Button variant="secondary" type="button" disabled={write.busy} onClick={() => { answer(false) }}>
          {t('playerConsent.deny')}
        </Button>
      </p>
    </>
  )
}

export function PlayerConsentPage() {
  const t = useT()
  const { status, session } = useSession()
  const requestId = useQuery().get('r')
  let body
  if (requestId === null || !REQUEST_ID.test(requestId)) {
    body = <Notice kind="error">{t('playerConsent.expired')}</Notice>
  } else if (status === 'loading') {
    body = <Loading />
  } else if (status === 'error') {
    // Not known whether anyone is signed in; the frame offers the retry (`SessionUnread`).
    body = <p>{t('shell.requireAuth.errorTryAgain')}</p>
  } else if (!session?.authenticated) {
    // Back through the server's continue step, which checks the request again (and this browser).
    const returnTo = encodeURIComponent(`/oidc/authorize/continue?r=${requestId}`)
    body = (
      <p>
        <Button asChild>
          <Link to={`/signin?return_to=${returnTo}`}>
            {t('auth.signIn')}
          </Link>
        </Button>
      </p>
    )
  } else {
    body = <Consent requestId={requestId} />
  }
  return <Card title={t('playerConsent.title')}>{body}</Card>
}
