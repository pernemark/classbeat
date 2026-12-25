import { useState, type FormEvent } from 'react'
import { getUser } from '../../api/admin'
import { deleteUser } from '../../api/adminUserWrites'
import { Field, Notice } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../../components/ui/dialog'
import { WriteUnknown } from '../../components/WriteUnknown'
import { useRouter } from '../../router/Router'
import { adminText } from './noAnswerTexts'
import { isReason } from './StepUp'
import { useAdminChange } from './useAdminChange'

const TEXTS = {
  late: (params: Record<string, string>) => adminText('unknown.admin.deleteUser.late', params),
  lost: () => adminText('unknown.admin.deleteUser.lost'),
}

async function accountIsThere(userId: string): Promise<boolean> {
  try {
    await getUser(userId)
    return true
  } catch (error) {
    if (isReason(error, 404, 'not_found')) return false
    throw error
  }
}

/** Delete with the account's email typed to confirm. The typed text goes only in the request body. */
export function DeleteUser({ userId, email }: { userId: string; email: string }) {
  const action = useAdminChange({ read: () => accountIsThere(userId) })
  const { navigate } = useRouter()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const matches = typed.trim().toLowerCase() === email.trim().toLowerCase()

  const close = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setTyped('')
      action.clear()
      action.withdraw()
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!matches || action.busy) return
    void action.send((listener) => deleteUser(userId, typed, listener), {
      went: (there) => !there,
      // Gone: deleted by the earlier send of this, for all the page knows.
      already: (error, doubt) => doubt && isReason(error, 404, 'not_found'),
      done: () => {
        navigate('/admin/users')
      },
    })
  }

  return (
    <>
    {/* Closed while the answer was still out: it is said on the page instead. */}
    {open ? null : <WriteUnknown write={action} texts={TEXTS} />}
      <Dialog open={open} onOpenChange={close}>
        <DialogTrigger asChild>
          <Button variant="danger">Delete account</Button>
        </DialogTrigger>
        {open ? (
          <DialogContent aria-describedby="delete-user-description" lang="en">
            <DialogTitle>Delete this account?</DialogTitle>
            <DialogDescription id="delete-user-description">
              This deletes the account and everything it owns: classes, plans and connections. It cannot be undone.
              Type the account&rsquo;s email to confirm.
            </DialogDescription>
            {action.error !== null ? <Notice kind="error">{action.error}</Notice> : null}
            <WriteUnknown write={action} texts={TEXTS} />
            <form onSubmit={submit}>
              <Field
                label="Email"
                type="email"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value)
                }}
              />
              <Button type="submit" variant="danger" disabled={!matches || action.busy}>
                Delete for good
              </Button>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  )
}
