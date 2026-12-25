import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { requestEmailChange } from '../../api/auth'
import { useGuard } from '../../auth/prompts'
import { useWrite } from '../../hooks/useWrite'
import { Trans, useT } from '../../i18n/I18n'
import { Button } from '../ui/button'
import { Field, Notice, Section } from '../forms'
import { UnknownNotice } from '../UnknownNotice'

/**
 * The email address section: the current address and a "Change" button. The form for a new
 * address opens on demand; Cancel, Escape and a sent request fold it away again.
 */
export function ChangeEmail({ current }: { current: string }) {
  const t = useT()
  const formId = useId()
  const [open, setOpen] = useState(false)
  const guard = useGuard(open)
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [asked, setAsked] = useState('')
  // Asking twice only sends another mail; every link works (`auth/email_routes.py`).
  const action = useWrite({ repeat: true })
  const typed = useRef('')
  const form = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])

  const type = (value: string) => {
    typed.current = value
    setEmail(value)
  }
  const fold = () => {
    setOpen(false)
    type('')
    action.clear()
  }
  const close = () => {
    fold()
    opener.current?.focus()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const wanted = email.trim()
    setSentTo(null)
    setAsked(wanted)
    void action.send((listener) => guard({ text: 'guard.do.email', params: { email: wanted } }, (mine) => requestEmailChange(wanted, mine), listener), {
      done: () => {
        setSentTo(wanted)
        if (typed.current.trim() !== wanted) return // folded away meanwhile, or another address
        // A late answer takes the focus from nobody who has gone on to something else.
        const held = document.activeElement
        if (held === null || held === document.body || form.current?.contains(held)) close()
        else fold()
      },
    })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    // A request in flight finishes first: folding the form away would hide its outcome.
    if (event.key === 'Escape' && !action.busy) close()
  }

  return (
    <Section title={t('cred.email.title')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="wrap-anywhere">
          <Trans id="cred.email.current" slots={{ email: <strong>{current}</strong> }} />
        </p>
        <Button
          ref={opener}
          variant="secondary"
          aria-expanded={open}
          aria-controls={formId}
          onClick={() => {
            if (open) close()
            else {
              setSentTo(null)
              setOpen(true)
            }
          }}
        >
          {t('cred.email.edit')}
        </Button>
      </div>
      {sentTo ? <Notice kind="success">{t('cred.email.sent', { email: sentTo })}</Notice> : null}
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      {action.unknown ? <UnknownNotice>{[t('unknown.emailRequest', { email: asked })]}</UnknownNotice> : null}
      <div id={formId}>
        {open ? (
          <form ref={form} onSubmit={submit} onKeyDown={onKeyDown}>
            <Field
              ref={input}
              label={t('cred.email.newLabel')}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                type(e.target.value)
              }}
              required
            />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={action.busy}>
                {t('cred.email.change')}
              </Button>
              <Button variant="secondary" disabled={action.busy} onClick={close}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </Section>
  )
}
