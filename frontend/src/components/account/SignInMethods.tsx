import { getIdentities, startOAuth, unlinkIdentity } from '../../api/auth'
import { providerName } from '../../api/messages'
import { useGuard, type Asked } from '../../auth/prompts'
import { isGone, useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useMounted } from '../../hooks/useMounted'
import { useRead } from '../../hooks/useRead'
import { useT } from '../../i18n/I18n'
import { goToProvider } from '../../lib/navigation'
import { Notice, Section, useAction } from '../forms'
import { ReadFailed } from '../ReadFailed'
import { ReadStale } from '../ReadStale'
import { WriteUnknown } from '../WriteUnknown'
import { Loading } from '../Loading'
import { ConfirmLoss } from './ConfirmLoss'

/** Linked providers and the password: link, unlink (recent auth and step-up as needed). */
export function SignInMethods() {
  const t = useT()
  const guard = useGuard()
  const mounted = useMounted()
  const read = useRead(getIdentities)
  const { data: state, failure, reading, retry, reload, replace } = read
  const change = useCheckedWrite({ read: getIdentities, show: replace })
  const action = useAction()

  const unlink = (id: string, provider: string) => {
    action.clear()
    const what: Asked = { text: 'signin.unlink', params: { provider: providerName(provider) }, destructive: true }
    void change.send((listener) => guard(what, (mine) => unlinkIdentity(id, mine), listener), {
      about: id,
      went: (seen) => !seen.identities.some((item) => item.id === id),
      already: isGone,
      done: async (_answer, seen) => {
        if (seen === null) await reload()
      },
    })
  }
  const link = (provider: string) => {
    change.clear()
    void action.run(async () => {
      const what: Asked = { text: 'signin.link', params: { provider: providerName(provider) } }
      const url = await guard(what, ({ still }) => startOAuth(provider, 'link', { returnTo: '/account' }, still))
      if (mounted()) goToProvider(url)
    })
  }

  if (state === undefined) {
    return (
      <Section title={t('signin.title')}>
        {failure === null ? <Loading /> : <ReadFailed failure={failure} reading={reading} onRetry={retry} />}
      </Section>
    )
  }
  const busy = action.busy || change.busy
  const error = action.error ?? change.error
  const linked = new Set(state.identities.map((item) => item.provider))
  const linkable = state.available.filter((provider) => !linked.has(provider))
  return (
    <Section title={t('signin.title')}>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <WriteUnknown write={change} />
      <ReadStale read={read} />
      <ul className="rows">
        <li>
          <span>{t('signin.password')}</span>
          <span className="muted">
            {state.hasPassword ? t('signin.passwordSet') : t('signin.passwordNotSet')}
          </span>
        </li>
        {state.identities.map((item) => (
          <li key={item.id}>
            <span>{providerName(item.provider)}</span>
            <ConfirmLoss
              trigger={
                <button type="button" className="button button--secondary" disabled={busy}>
                  {t('signin.unlink', { provider: providerName(item.provider) })}
                </button>
              }
              title={t('signin.unlink', { provider: providerName(item.provider) })}
              warning={t('signin.unlinkWarning', { provider: providerName(item.provider) })}
              yes={t('signin.unlink', { provider: providerName(item.provider) })}
              onYes={() => {
                unlink(item.id, item.provider)
              }}
            />
          </li>
        ))}
      </ul>
      {linkable.map((provider) => (
        <button
          key={provider}
          type="button"
          className="button button--secondary"
          disabled={busy}
          onClick={() => {
            link(provider)
          }}
        >
          {t('signin.link', { provider: providerName(provider) })}
        </button>
      ))}
    </Section>
  )
}
