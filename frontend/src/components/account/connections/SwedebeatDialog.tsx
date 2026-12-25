import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../../../api/client'
import {
  connectSwedebeat,
  getConnectionsView,
  setSwedebeatPreference,
  type Connection,
  type ConnectionsAnswer,
} from '../../../api/connections'
import { errorMessage } from '../../../api/messages'
import { PromptCancelled, useGuard } from '../../../auth/prompts'
import { useMounted } from '../../../hooks/useMounted'
import { useCheckedWrite } from '../../../hooks/useCheckedWrite'
import type { CatalogueKey } from '../../../i18n/en'
import { useT } from '../../../i18n/I18n'
import { t as translate } from '../../../i18n/t'
import { WriteUnknown } from '../../WriteUnknown'
import { Field, Notice } from '../../forms'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog'
import { madeSince } from './connectWrite'

const CONNECT_ERRORS: Record<string, CatalogueKey> = {
  invalid_credentials: 'swed.err.invalid_credentials',
  upstream_unavailable: 'swed.err.upstream_unavailable',
  app_key_unavailable: 'swed.err.app_key_unavailable',
  feature_off: 'swed.err.feature_off',
  sign_out_required: 'swed.err.sign_out_required',
  unknown: 'swed.err.unknown',
}

function connectError(error: unknown): string {
  if (error instanceof ApiError && error.status !== 429 && error.reason !== null) {
    const known = Object.hasOwn(CONNECT_ERRORS, error.reason) ? CONNECT_ERRORS[error.reason] : undefined
    if (known !== undefined) return translate(known)
  }
  return errorMessage(error)
}

/**
 * Connect Swedebeat (ADR 0028 section 1, item 2). The stored "I use Swedebeat" preference (#525) is
 * what lets the backend talk to Swedebeat at all, so the dialog stores it as on, then connects. If
 * the dialog ends without a connection the preference is put back as it was: a failed attempt
 * leaves nothing half-set.
 *
 * Connecting through the gateway always signs the account out of the Swedebeat app on other devices
 * (ADR 0035 section 4), so the form says so up front and needs a ticked "I understand" box, unticked
 * on every open, before it sends anything; only then does it send `force: true`. The box is described
 * by the notice (`aria-describedby`), so a screen reader reads what "I understand" agrees to.
 *
 * Every call the dialog makes goes through one queue, so a rollback never lands before an attempt it
 * follows (a close during a slow connect) or after one that came later (a reopen and a new try), and
 * whether anything was connected is read when the rollback runs, not when it was asked for. A connect
 * with no answer keeps its place until it is lost or the list shows its connection.
 */
export function SwedebeatDialog({
  open,
  wasUsing,
  before,
  onSeen,
  onClose,
  onConnected,
}: {
  open: boolean
  /** The stored preference. */
  wasUsing: boolean
  /** The connection there is now, connected or to be made again. */
  before: Connection | null
  /** Shows what was read when a connect had no answer. */
  onSeen: (seen: ConnectionsAnswer) => void
  onClose: () => void
  onConnected: (connection: Connection) => void
}) {
  const t = useT()
  const guard = useGuard(open)
  const mounted = useMounted()
  const action = useCheckedWrite({ read: getConnectionsView, show: onSeen, sure: true })
  const again = before !== null
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [understood, setUnderstood] = useState(false)
  const noticeId = useId()
  // Unticked on every open, however the last opening ended (a close or a connection): reset while
  // rendering the opening, not in an effect, so the box is never shown ticked.
  const [shownOpen, setShownOpen] = useState(open)
  // As it was at the opening: a look during the attempt sees the one this dialog has stored.
  const [wasOn, setWasOn] = useState(wasUsing)
  if (open !== shownOpen) {
    setShownOpen(open)
    if (open) {
      setUnderstood(false)
      setWasOn(wasUsing)
    }
  }
  const done = useRef(false)
  const queue = useRef<Promise<void>>(Promise.resolve())

  /** `over` ends the wait for a job whose outcome the page has found out by itself. */
  const enqueue = <T,>(job: () => Promise<T>, over?: Promise<void>): Promise<T> => {
    const result = queue.current.then(job)
    const settled: Promise<unknown> = over === undefined ? result : Promise.race([result, over])
    queue.current = settled.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  // Each opening starts with nothing connected, whatever an earlier opening ended with.
  useEffect(() => {
    if (open) done.current = false
  }, [open])

  const close = () => {
    action.clear()
    // Put the preference back when nothing was connected (best effort: a failure leaves it on, which
    // only means Swedebeat is offered, never that anything is sent without a connection).
    if (!wasOn) {
      void enqueue(async () => {
        if (!done.current) await setSwedebeatPreference(false)
      }).catch(() => undefined)
    }
    onClose()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!understood) return
    const sent = { email: email.trim(), password, force: true }
    const forget = () => {
      setPassword('') // the password is not kept on the page after the attempt
    }
    let end = () => {}
    const over = new Promise<void>((resolve) => {
      end = resolve
    })
    void action.send(
      (listener) =>
        enqueue(async () => {
          await setSwedebeatPreference(true)
          const made = await guard(
            { text: again ? 'swed.connectAgain' : 'swed.connect' },
            (mine) => connectSwedebeat(sent.email, sent.password, sent.force, mine),
            listener,
          ).catch(async (error: unknown) => {
            // The page was left with the prompt open: `close` never runs, so the preference goes back here.
            if (error instanceof PromptCancelled && !mounted() && !wasOn) {
              await setSwedebeatPreference(false).catch(() => undefined)
            }
            throw error
          })
          done.current = true // before the queue goes on: no rollback after a connection
          return made
        }, over),
      {
        went: (seen) => madeSince(before, 'swedebeat', seen) !== null,
        done: (answer, seen) => {
          forget()
          done.current = true
          end()
          const made = answer ?? (seen === null ? null : madeSince(before, 'swedebeat', seen))
          if (made === null) return
          // Found by a look: a rollback may have run since the answer was lost.
          if (answer === null) void enqueue(() => setSwedebeatPreference(true)).catch(() => undefined)
          onConnected(made)
        },
        spent: forget,
        describe: connectError,
      },
    )
    setEmail(sent.email)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogContent>
        <DialogTitle>{t('swed.connect')}</DialogTitle>
        <DialogDescription>{t('conn.noPassword')}</DialogDescription>
        {action.error ? <Notice kind="error">{action.error}</Notice> : null}
        <WriteUnknown
          write={action}
          texts={{ lost: 'unknown.connect.lost' }}
          params={{ service: t('swed.title') }}
          again="unknown.connect.phone"
        />
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Field
            label={t('swed.email')}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
            }}
            required
          />
          <Field
            label={t('swed.password')}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
            }}
            required
          />
          <p id={noticeId} className="m-0 text-[0.9375rem]">
            {t('swed.signOutNotice')}
          </p>
          <label className="check">
            <input
              type="checkbox"
              aria-describedby={noticeId}
              checked={understood}
              onChange={(e) => {
                setUnderstood(e.target.checked)
              }}
              required
            />
            {t('swed.signOutConfirm')}
          </label>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={action.busy || !understood}>
              {again ? t('swed.connectAgain') : t('swed.connect')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
