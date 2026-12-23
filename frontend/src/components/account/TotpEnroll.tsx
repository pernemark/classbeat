import { useState, type FormEvent } from 'react'
import { confirmTotp, startTotp, type Enrollment } from '../../api/mfa'
import { ApiError } from '../../api/client'
import { useGuard } from '../../auth/prompts'
import { useSession } from '../../auth/SessionContext'
import { Trans, useT } from '../../i18n/I18n'
import { Field, Notice, useAction } from '../forms'
import { QrCode } from './QrCode'
import { UnknownOutcome } from './UnknownOutcome'
import { useAccountChange } from './useAccountChange'

/** Shown once after enrolment or regeneration. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const t = useT()
  return (
    <div className="codes">
      <p>
        <Trans id="mfa.recoveryText" slots={{ title: <strong>{t('mfa.recoveryTitle')}</strong> }} />
      </p>
      <ul aria-label={t('mfa.recoveryList')}>
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** QR code and manual key, then the first code to confirm. The QR is an image, not markup. */
export function TotpEnroll({ onEnrolled }: { onEnrolled?: () => void }) {
  const t = useT()
  const guard = useGuard()
  const { refresh } = useSession()
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const start = useAction()
  const change = useAccountChange()

  const begin = () => {
    change.clear()
    void start.run(async () => {
      setEnrollment(await guard(startTotp))
    })
  }
  const confirm = (event: FormEvent) => {
    event.preventDefault()
    if (enrollment === null) return
    void change.send(async (listener) => {
      try {
        setCodes(await guard(() => confirmTotp(enrollment.pending, code.trim(), listener)))
      } catch (error) {
        // Two-factor was turned on from another device meanwhile (this session stays valid). This set-up
        // can never be confirmed now: back to the first button, with the message.
        if (error instanceof ApiError && error.reason === 'totp_changed') {
          setEnrollment(null)
          setCode('')
        }
        throw error
      }
    })
  }

  if (codes !== null) {
    return (
      <>
        <RecoveryCodes codes={codes} />
        <button
          className="button"
          type="button"
          onClick={() => {
            // Not before: a session read that fails replaces the page, and the codes are shown only here.
            void refresh()
            onEnrolled?.()
          }}
        >
          {t('mfa.saved')}
        </button>
      </>
    )
  }
  if (enrollment === null) {
    return (
      <>
        {start.error || change.error ? <Notice kind="error">{start.error ?? change.error}</Notice> : null}
        <button className="button" type="button" disabled={start.busy} onClick={begin}>
          {t('mfa.setUp')}
        </button>
      </>
    )
  }
  return (
    <>
      <p>{t('mfa.scan')}</p>
      <QrCode svg={enrollment.qrSvg} label={t('mfa.qrLabel')} />
      <p>
        <Trans id="mfa.key" slots={{ key: <code className="break-all">{enrollment.secret}</code> }} />
      </p>
      {change.error ? <Notice kind="error">{change.error}</Notice> : null}
      {change.unknown ? <UnknownOutcome of="on" /> : null}
      <form onSubmit={confirm}>
        <Field
          label={t('mfa.codeLabel')}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value)
          }}
          required
        />
        <button className="button" type="submit" disabled={change.busy}>
          {t('mfa.turnOn')}
        </button>
      </form>
    </>
  )
}
