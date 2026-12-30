import { useState, type FormEvent } from 'react'
import { deleteAccount } from '../../api/accountData'
import { useGuard } from '../../auth/prompts'
import { useDeletion } from '../../auth/useDeletion'
import { useT } from '../../i18n/I18n'
import { Field, Notice } from '../forms'
import { NoticeIcon } from '../NoticeIcon'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../ui/dialog'

/**
 * Delete my account (ADR 0014 section 3). The user confirms by typing their email; the request
 * (`POST /api/account/delete`) carries it, and the server checks it against the account's. It
 * goes through the guard, which asks for recent authentication and, with two-factor on, a step-up
 * code, exactly as the server answers. The dialog closes before the request so the guard's prompt
 * is on top. The typed text is sent only to that request and kept nowhere. The page frame waits for the
 * answer (`useDeletion`) and says what it found when none comes. The confirmation is this section's, not the
 * frame's: leaving the page before it is given ends the deletion, as nothing has been deleted yet and a prompt
 * on another page would ask about something no longer in view. A request already sent is not touched.
 */
export function DeleteAccount({ email }: { email: string }) {
  const t = useT()
  const guard = useGuard()
  const deletion = useDeletion()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const matches = email !== '' && typed.trim().toLowerCase() === email.trim().toLowerCase()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!matches) return
    const confirmEmail = typed.trim()
    setOpen(false)
    setTyped('')
    deletion.remove((listener) =>
      guard({ text: 'guard.do.delete', params: { email }, destructive: true }, (mine) => deleteAccount(confirmEmail, mine), listener),
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {deletion.error && !deletion.waited ? <Notice kind="error">{deletion.error}</Notice> : null}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) setTyped('')
        }}
      >
        <div>
          {/* The trigger belongs to the dialog, so focus returns to it when the dialog closes. */}
          <DialogTrigger asChild>
            <Button variant="danger" disabled={deletion.busy}>
              {t('delete.button')}
            </Button>
          </DialogTrigger>
        </div>
        {open ? (
          <DialogContent aria-describedby="delete-account-description delete-account-also delete-account-stays">
            <DialogTitle>{t('delete.title')}</DialogTitle>
            <div className="notice" data-kind="warning">
              <NoticeIcon kind="warning" />
              <DialogDescription id="delete-account-description" className="mb-2 text-text">
                {t('delete.text')}
              </DialogDescription>
              <p className="m-0 mb-2" id="delete-account-also">
                {t('delete.also')}
              </p>
              <p className="m-0" id="delete-account-stays">
                {t('delete.stays')}
              </p>
            </div>
            <form onSubmit={submit}>
              <Field
                label={t('delete.emailLabel')}
                type="email"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value)
                }}
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="danger" disabled={!matches}>
                  {t('delete.confirm')}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setOpen(false)
                    setTyped('')
                  }}
                >
                  {t('delete.keep')}
                </Button>
              </div>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  )
}
