import { useState } from 'react'
import { listPasskeys, removePasskey, renamePasskey, type PasskeyList } from '../../api/passkeys'
import { passkeyErrorMessage, registerPasskey } from '../../auth/passkeyCeremony'
import { useGuard, type Asked } from '../../auth/prompts'
import { passkeysSupported } from '../../auth/webauthn'
import { isGone, useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useRead } from '../../hooks/useRead'
import { useT } from '../../i18n/I18n'
import { Field, Notice, Section } from '../forms'
import { ReadFailed } from '../ReadFailed'
import { ReadStale } from '../ReadStale'
import { WriteUnknown } from '../WriteUnknown'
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
  const read = useRead(listPasskeys)
  const { data: state, failure, reading, retry, reload, replace } = read
  const action = useCheckedWrite({ read: listPasskeys, show: replace })
  const [adding, setAdding] = useState(false)
  // Without the list, only a user who is offered passkeys is told it could not be read.
  const offered = useSession().session?.passkeys === true
  const [name, setName] = useState('')
  const [note, setNote] = useState<string | null>(null)

  if (state === undefined) {
    // No card while it is read (with the flag off and no passkey there is none at all), but a failed read says so.
    return failure === null || !offered ? null : (
      <Section title={t('passkey.title')}>
        <ReadFailed failure={failure} reading={reading} onRetry={retry} />
      </Section>
    )
  }
  if (!state.enabled && state.passkeys.length === 0) return null

  const listed = async (seen: PasskeyList | null) => {
    if (seen === null) await reload()
  }
  const add = () => {
    const before = new Set(state.passkeys.map((passkey) => passkey.id))
    const label = name.trim() === '' ? undefined : name.trim()
    setAdding(true)
    setNote(null)
    // One guard around the whole ceremony: after a re-authentication it starts afresh.
    void action.send((listener) => guard({ text: 'passkey.add' }, (mine) => registerPasskey(label, mine), listener), {
      went: (seen) => seen.passkeys.some((passkey) => !before.has(passkey.id)),
      done: async (_answer, seen) => {
        setName('')
        // Found by looking: it may have been added in another tab, and the list cannot tell (it has no
        // credential id). So the user is told its name, and what to do if it is not theirs.
        const fresh = seen?.passkeys.filter((passkey) => !before.has(passkey.id)) ?? []
        if (fresh.length > 0) {
          setNote(t('unknown.passkey.found', { name: fresh.map((one) => one.label).join(', ') }))
        }
        await listed(seen)
      },
      describe: passkeyErrorMessage,
    })
  }
  const nameOf = (id: string) => state.passkeys.find((passkey) => passkey.id === id)?.label ?? ''
  const rename = (id: string, label: string) => {
    setAdding(false)
    setNote(null)
    const now = (seen: PasskeyList) => seen.passkeys.find((passkey) => passkey.id === id)
    const what: Asked = { text: 'guard.do.passkeyRename', params: { name: nameOf(id) } }
    void action.send((listener) => guard(what, (mine) => renamePasskey(id, label, mine), listener), {
      // Over as well when the passkey was removed meanwhile: there is nothing left to rename.
      went: (seen) => now(seen) === undefined || now(seen)?.label === label.trim(),
      already: isGone,
      done: async (answer, seen) => {
        if (answer === null && (seen === null || now(seen) === undefined)) {
          setNote(t('passkey.gone'))
        }
        await listed(seen)
      },
    })
  }
  const remove = (id: string) => {
    setAdding(false)
    setNote(null)
    const what: Asked = { text: 'guard.do.passkeyRemove', params: { name: nameOf(id) }, destructive: true }
    void action.send((listener) => guard(what, (mine) => removePasskey(id, mine), listener), {
      about: id,
      went: (seen) => !seen.passkeys.some((passkey) => passkey.id === id),
      already: isGone,
      done: (_answer, seen) => listed(seen),
    })
  }
  const full = state.passkeys.length >= state.max
  return (
    <Section title={t('passkey.title')}>
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      <WriteUnknown write={action} texts={adding ? { lost: 'unknown.passkey.lost' } : undefined}>
        {note ? <Notice>{note}</Notice> : null}
      </WriteUnknown>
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
