import { useId, useState, type FormEvent } from 'react'
import { requestInvite } from '../../api/inviteRequest'
import { useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { useWrite } from '../../hooks/useWrite'
import { Field, Notice } from '../forms'
import { UnknownNotice } from '../UnknownNotice'
import { SegmentedControl } from '../ui/segmented-control'
import { AuthCard } from './AuthCard'
import { AuthSplit } from './AuthSplit'
import { useCaptcha } from './Turnstile'
import { Button } from '../ui/button'

type Answer = 'yes' | 'no' | ''

/**
 * "Request an invite" (ADR 0033): shown on the sign-up screen only while sign-up is invite-only.
 * Every accepted request gets the same neutral confirmation, so the page can never tell whether an
 * address is known. A refusal (closed, rate limit, the security check) is worded by the catalogue.
 */
export function InviteRequestForm() {
  const t = useT()
  const [email, setEmail] = useState('')
  const [heardFrom, setHeardFrom] = useState('')
  const [instructor, setInstructor] = useState<Answer>('')
  const [missing, setMissing] = useState(false)
  const [sent, setSent] = useState(false)
  // A second request for an address that waits is ignored (`auth/invite_request_routes.py`).
  const write = useWrite({ repeat: true })
  const captcha = useCaptcha('invite_request')
  const labelId = useId()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!captcha.ready) return
    if (instructor === '') {
      write.clear()
      setMissing(true)
      return
    }
    const captchaToken = captcha.token
    const input = { email, heardFrom, instructor: instructor === 'yes', captchaToken }
    void write.send((listener) => requestInvite(input, listener), {
      done: () => {
        setSent(true)
      },
      spent: () => {
        // The token was sent, so it is spent whatever the answer: the check runs again.
        if (captchaToken !== null) captcha.reset()
      },
    })
  }

  if (sent) {
    return (
      <AuthSplit>
        <AuthCard title={t('inviteRequest.title')}>
          <Notice kind="success">{t('inviteRequest.sent')}</Notice>
          <p className="card__links">
            <Link to="/signup">{t('inviteRequest.back')}</Link>
          </p>
        </AuthCard>
      </AuthSplit>
    )
  }

  return (
    <AuthSplit>
      <AuthCard title={t('inviteRequest.title')}>
        <p className="auth__lead">{t('inviteRequest.lead')}</p>
        {write.error ? <Notice kind="error">{write.error}</Notice> : null}
        {write.unknown ? <UnknownNotice>{[t('unknown.invite')]}</UnknownNotice> : null}
        <form onSubmit={submit}>
          <Field
            label={t('common.email')}
            type="email"
            autoComplete="email"
            value={email}
            required
            onChange={(e) => {
              setEmail(e.target.value)
            }}
          />
          <Field
            label={t('inviteRequest.heardFrom')}
            autoComplete="off"
            maxLength={300}
            value={heardFrom}
            onChange={(e) => {
              setHeardFrom(e.target.value)
            }}
          />
          <div className="field">
            <p id={labelId} className="m-0 mb-2">
              {t('inviteRequest.instructor')}
            </p>
            <SegmentedControl<Answer>
              aria-labelledby={labelId}
              value={instructor}
              options={[
                { value: 'yes', label: t('inviteRequest.yes') },
                { value: 'no', label: t('inviteRequest.no') },
              ]}
              onValueChange={(value) => {
                setInstructor(value)
                setMissing(false)
              }}
            />
            {missing ? (
              <p className="field__hint" role="alert">
                {t('inviteRequest.chooseInstructor')}
              </p>
            ) : null}
          </div>
          {captcha.element}
          <Button className="w-full"
            type="submit"
            disabled={write.busy || !captcha.ready}
            aria-describedby={captcha.describedBy}
          >
            {t('inviteRequest.submit')}
          </Button>
        </form>
        <p className="card__links">
          <Link to="/signup">{t('inviteRequest.back')}</Link>
        </p>
      </AuthCard>
    </AuthSplit>
  )
}
