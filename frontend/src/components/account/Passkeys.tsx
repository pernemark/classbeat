import { useState } from 'react'
import { listPasskeys, removePasskey, renamePasskey } from '../../api/passkeys'
import { passkeyErrorMessage, registerPasskey } from '../../auth/passkeyCeremony'
import { useGuard } from '../../auth/prompts'
import { passkeysSupported } from '../../auth/webauthn'
import { useRead } from '../../hooks/useRead'
import { useT } from '../../i18n/I18n'
import { Field, Notice, Section, useAction } from '../forms'
import { ReadFailed } from '../ReadFailed'
import { ReadStale } from '../ReadStale'
import { useSession } from '../../auth/SessionContext'
import { PasskeyRow } from './PasskeyRow'

/**
 * The Passkeys card (ADR 0019 sections 1 and 5). Without WebAuthn in the browser there is no
 * card at all. With the flag off it shows only when the user already has a passkey, so they can
 * still remove it. Every write runs through the guard (recent auth, and step-up with TOTP).
 */
export function Passkeys() {
  if (!passkeysSupported()) return null
  return <PasskeysCard />
}

function PasskeysCard() {
  const t = useT()
  const guard = useGuard()
  const action = useAction()
  const read = useRead(listPasskeys)
  const { data: state, failure, reading, retry, reload } = read
  // Without the list, only a user who is offered passkeys is told it could not be read.
  const offered = useSession().session?.passkeys === true
  const [name, setName] = useState('')

  if (state === undefined) {
    // No card while it is read (with the flag off and no passkey there is none at all), but a failed read says so.
    return failure === null || !offered ? null : (
      <Section title={t('passkey.title')}>
        <ReadFailed failure={failure} reading={reading} onRetry={retry} />
      </Section>
    )
  }
  if (!state.enabled && state.passkeys.length === 0) return null

  const add = () => {
    void action.run(async () => {
      // One guard around the whole ceremony: after a re-authentication it starts afresh.
      await guard(() => registerPasskey(name.trim() === '' ? undefined : name.trim()))
      setName('')
      await reload()
    }, passkeyErrorMessage)
  }
  const rename = (id: string, label: string) => {
    void action.run(async () => {
      await guard(() => renamePasskey(id, label))
      await reload()
    })
  }
  const remove = (id: string) => {
    void action.run(async () => {
      await guard(() => removePasskey(id))
      await reload()
    })
  }
  const full = state.passkeys.length >= state.max
  return (
    <Section title={t('passkey.title')}>
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      <ReadStale read={read} />
      {state.enabled ? <p>{t('passkey.intro')}</p> : <Notice>{t('passkey.off')}</Notice>}
      {state.passkeys.length === 0 ? (
        <p className="muted">{t('passkey.none')}</p>
      ) : (
        <ul className="rows">
          {state.passkeys.map((passkey) => (
            <PasskeyRow
              key={passkey.id}
              passkey={passkey}
              busy={action.busy}
              canRename={state.enabled}
              onRename={rename}
              onRemove={remove}
            />
          ))}
        </ul>
      )}
      {state.enabled ? (
        full ? (
          <p className="muted">{t('passkey.limit')}</p>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              add()
            }}
          >
            <Field
              label={t('passkey.nameOptional')}
              hint={t('passkey.nameHint')}
              value={name}
              maxLength={64}
              onChange={(event) => {
                setName(event.target.value)
              }}
            />
            <button type="submit" className="button" disabled={action.busy}>
              {t('passkey.add')}
            </button>
          </form>
        )
      ) : null}
    </Section>
  )
}
