import { useEffect, useState, type FormEvent } from 'react'
import { getMfaStatus, regenerateRecoveryCodes, removeTotp, verifyMfa, type MfaStatus } from '../../api/mfa'
import { ApiError } from '../../api/client'
import { type Listener } from '../../api/deadline'
import { errorMessage } from '../../api/messages'
import { useGuard } from '../../auth/prompts'
import { useSession } from '../../auth/SessionContext'
import { useT } from '../../i18n/I18n'
import { Field, Notice, Section } from '../forms'
import { ConfirmLoss } from './ConfirmLoss'
import { RecoveryCodes, TotpEnroll } from './TotpEnroll'
import { UnknownOutcome } from './UnknownOutcome'
import { useAccountChange } from './useAccountChange'
import { NoticeIcon } from '../NoticeIcon'
import { UnknownNotice } from '../UnknownNotice'
import { Button } from '../ui/button'
import { Loading } from '../Loading'

/**
 * The admin second step after sign-in: a TOTP or recovery code. One code is sent, once. When its answer is
 * lost, or late and the admin wants to know, `onLost` asks the server where the check stands, and the caller
 * shows a new, empty prompt if a code is still needed.
 */
export function MfaPrompt({
  onVerified,
  onLost,
  onSend,
  waiting,
}: {
  onVerified: () => void
  /** A code is sent: what was said about an earlier one is over. */
  onSend?: () => void
  onLost: () => void
  /** What to say while the answer is late, and once none can come. */
  waiting: { late: string; lost: string }
}) {
  const t = useT()
  const { refresh } = useSession()
  const [code, setCode] = useState('')
  const change = useAccountChange()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void change.send(async (listener) => {
      onSend?.()
      await verifyMfa(code.trim(), listener)
      await refresh() // the code was right: with no answer the page goes on as it is
      onVerified()
    }).then((sent) => {
      if (sent === 'unknown') onLost()
    })
  }
  return (
    <form onSubmit={submit}>
      {change.error ? <Notice kind="error">{change.error}</Notice> : null}
      {change.unknown ? (
        <UnknownNotice
          checking
          actions={
            change.lost ? null : (
              <Button type="button" variant="secondary" onClick={onLost}>
                {t('unknown.check')}
              </Button>
            )
          }
        >
          {[change.lost ? waiting.lost : waiting.late]}
        </UnknownNotice>
      ) : null}
      <Field
        label={t('mfa.verifyLabel')}
        autoComplete="one-time-code"
        value={code}
        onChange={(e) => {
          setCode(e.target.value)
        }}
        required
      />
      <button className="button" type="submit" disabled={change.busy}>
        {t('mfa.verify')}
      </button>
    </form>
  )
}

const OFF: MfaStatus = { totpEnabled: false, recoveryCodesLeft: 0 }

export function TwoFactor() {
  const t = useT()
  const guard = useGuard()
  const { refresh } = useSession()
  const [status, setStatus] = useState<MfaStatus | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const change = useAccountChange()
  const [asked, setAsked] = useState<'off' | 'codes'>('off')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    getMfaStatus().then(
      (loaded) => {
        if (current) setStatus(loaded)
      },
      (error: unknown) => {
        if (current) setLoadError(errorMessage(error))
      },
    )
    return () => {
      current = false
    }
  }, [attempt])
  const reload = () => {
    setStatus(null)
    setLoadError(null)
    setAttempt((n) => n + 1)
  }

  // Each answer says what is true now, so nothing is read after it: a read that failed there would show
  // an error, and its "try again", over new codes or a two-factor that is already off.
  const send = (what: 'off' | 'codes', task: (listener: Listener) => Promise<void>) => {
    setAsked(what)
    void change.send(async (listener) => {
      try {
        await task(listener)
      } catch (error) {
        // Turned off elsewhere: the page was old.
        if (error instanceof ApiError && error.reason === 'totp_not_enabled') setStatus(OFF)
        throw error
      }
    })
  }
  const regenerate = () => {
    send('codes', async (listener) => {
      const fresh = await guard({ text: 'guard.do.newCodes', destructive: true }, regenerateRecoveryCodes, listener)
      setCodes(fresh)
      setStatus({ totpEnabled: true, recoveryCodesLeft: fresh.length })
    })
  }
  const remove = () => {
    setConfirmingRemove(false)
    send('off', async (listener) => {
      await guard({ text: 'mfa.remove', destructive: true }, removeTotp, listener)
      setCodes(null)
      setStatus(OFF)
      await refresh()
    })
  }

  if (status === null) {
    return (
      <Section title={t('mfa.title')}>
        {loadError === null ? (
          <Loading />
        ) : (
          <>
            <Notice kind="error">{loadError}</Notice>
            <button className="button" type="button" onClick={reload}>
              {t('common.tryAgain')}
            </button>
          </>
        )}
      </Section>
    )
  }
  return (
    <Section title={t('mfa.title')}>
      {change.error ? <Notice kind="error">{change.error}</Notice> : null}
      {change.unknown ? <UnknownOutcome of={asked} /> : null}
      {status.totpEnabled ? (
        <>
          <p>{t('mfa.enabled', { count: status.recoveryCodesLeft })}</p>
          {codes ? (
            <RecoveryCodes codes={codes} /> // no button for new ones under them: it would void these
          ) : (
            <ConfirmLoss
              trigger={
                <button className="button button--secondary" type="button" disabled={change.busy}>
                  {t('mfa.newCodes')}
                </button>
              }
              title={t('mfa.newCodes')}
              warning={t('mfa.newCodesWarning')}
              yes={t('guard.do.newCodes')}
              onYes={regenerate}
            />
          )}
          {confirmingRemove ? (
            <div className="notice" data-kind="warning" role="group" aria-label={t('mfa.confirmRemove')}>
              <NoticeIcon kind="warning" />
              <p>{t('mfa.removeWarning')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="danger" disabled={change.busy} onClick={remove}>
                  {t('mfa.yesRemove')}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setConfirmingRemove(false)
                  }}
                >
                  {t('mfa.keep')}
                </Button>
              </div>
            </div>
          ) : (
            <button
              className="button button--secondary"
              type="button"
              disabled={change.busy}
              onClick={() => {
                setConfirmingRemove(true)
              }}
            >
              {t('mfa.remove')}
            </button>
          )}
        </>
      ) : (
        <>
          <p>{t('mfa.offText')}</p>
          <TotpEnroll onEnrolled={reload} />
        </>
      )}
    </Section>
  )
}
