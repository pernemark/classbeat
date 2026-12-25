import { useState } from 'react'
import { ApiError } from '../api/client'
import { confirmUnsubscribe } from '../api/mailPrefs'
import { AuthCard as Card } from '../components/auth/AuthCard'
import { errorMessage } from '../api/messages'
import { useT } from '../i18n/I18n'
import { Notice } from '../components/forms'
import { UnknownNotice } from '../components/UnknownNotice'
import { useWrite } from '../hooks/useWrite'
import { stripFragment } from '../router/Router'
import { Button } from '../components/ui/button'

interface Tokens {
  category: string | null
  all: string | null
}

function readTokens(): Tokens {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return { category: params.get('token'), all: params.get('all') }
}

/**
 * `/unsubscribe#token=...&all=...` from an optional mail. Opening the link changes nothing: the
 * person picks a button, and only then is the matching signed token sent. The tokens live in the
 * fragment (never in a server log) and are removed from the address bar on mount.
 */
export function UnsubscribePage() {
  const t = useT()
  const [tokens] = useState(() => {
    const read = readTokens()
    stripFragment()
    return read
  })
  const [done, setDone] = useState<'category' | 'all' | null>(null)
  // The link stays valid and only ever turns mail off (`auth/mailprefs.py`), so either button may follow either.
  const write = useWrite({ repeat: true })

  if (tokens.category === null && tokens.all === null) {
    return (
      <Card title={t('unsub.title')}>
        <Notice kind="error">{t('unsub.needsLink')}</Notice>
      </Card>
    )
  }
  if (done !== null) {
    return (
      <Card title={t('unsub.doneTitle')}>
        <Notice kind="success">{done === 'all' ? t('unsub.doneAll') : t('unsub.doneCategory')}</Notice>
        <p>{t('unsub.doneNote')}</p>
      </Card>
    )
  }

  const choose = (kind: 'category' | 'all', token: string) => {
    void write.send((listener) => confirmUnsubscribe(token, listener), {
      done: () => {
        setDone(kind)
      },
      describe: (error) =>
        error instanceof ApiError && error.reason === 'link_invalid'
          ? t('unsub.linkInvalid')
          : errorMessage(error),
    })
  }
  return (
    <Card title={t('unsub.title')}>
      <p>{t('unsub.intro')}</p>
      {write.error ? <Notice kind="error">{write.error}</Notice> : null}
      {write.unknown ? <UnknownNotice>{[t('unknown.unsubscribe')]}</UnknownNotice> : null}
      <p className="flex flex-wrap gap-2">
        {tokens.category !== null ? (
          <Button
            type="button"
            disabled={write.busy}
            onClick={() => {
              if (tokens.category !== null) choose('category', tokens.category)
            }}
          >
            {t('unsub.stopCategory')}
          </Button>
        ) : null}
        {tokens.all !== null ? (
          <Button
            type="button"
            disabled={write.busy}
            onClick={() => {
              if (tokens.all !== null) choose('all', tokens.all)
            }}
          >
            {t('unsub.stopAll')}
          </Button>
        ) : null}
      </p>
    </Card>
  )
}
