import { useState, type FormEvent } from 'react'
import { changePassword } from '../../api/auth'
import { useGuard } from '../../auth/prompts'
import { useWrite } from '../../hooks/useWrite'
import { useT } from '../../i18n/I18n'
import { Field, Notice, Section } from '../forms'
import { UnknownNotice } from '../UnknownNotice'

export function ChangePassword() {
  const t = useT()
  const guard = useGuard()
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [saved, setSaved] = useState(false)
  const [mismatch, setMismatch] = useState(false)
  const action = useWrite({ repeat: 'lost' })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setSaved(false)
    if (password !== repeat) {
      setMismatch(true)
      return
    }
    setMismatch(false)
    const clear = (was: string) => (was === password ? '' : was) // what was typed since stays
    void action.send((listener) => guard({ text: 'guard.do.password' }, (mine) => changePassword(password, mine), listener), {
      done: () => {
        setSaved(true)
        setPassword(clear)
        setRepeat(clear)
      },
    })
  }

  return (
    <Section title={t('cred.password.title')}>
      {saved ? <Notice kind="success">{t('cred.password.saved')}</Notice> : null}
      {mismatch ? <Notice kind="error">{t('cred.password.mismatch')}</Notice> : null}
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      {action.unknown ? (
        <UnknownNotice>
          {[
            t(action.lost ? 'unknown.password.lost' : 'unknown.password.late'),
            t('unknown.password.devices'),
          ]}
        </UnknownNotice>
      ) : null}
      <form onSubmit={submit}>
        <Field
          label={t('cred.password.newLabel')}
          type="password"
          autoComplete="new-password"
          hint={t('cred.password.hint')}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value)
          }}
          required
        />
        <Field
          label={t('cred.password.repeatLabel')}
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => {
            setRepeat(e.target.value)
          }}
          required
        />
        <button className="button" type="submit" disabled={action.busy}>
          {t('cred.password.save')}
        </button>
      </form>
    </Section>
  )
}
