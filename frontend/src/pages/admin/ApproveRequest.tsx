import { useEffect, useState, type FormEvent } from 'react'
import type { ApproveInput, InviteRequest } from '../../api/adminInviteRequests'
import type { Plan } from '../../api/adminSettings'
import { SelectField } from '../../components/classes/fields'
import { Field, Notice, Section } from '../../components/forms'
import { ReadFailed } from '../../components/ReadFailed'
import { Button } from '../../components/ui/button'

/**
 * Approve one request (ADR 0033 section 3): pick the tier the new account starts with (or none),
 * how long the invite lasts and whether to mail the code. The plan list is the one Settings uses,
 * and so is `mailConfigured` (#989): with mail off the toggle is not offered at all, and while it is
 * not known (null) the page claims neither. The send itself is `useApproval`.
 */
export function ApproveRequest({
  request,
  plans,
  plansError,
  onRetryPlans,
  mailConfigured,
  busy,
  error,
  onApprove,
  onCancel,
  onGone,
}: {
  request: InviteRequest
  /** Lowest rank first; null while loading. */
  plans: Plan[] | null
  plansError: string | null
  onRetryPlans: () => void
  mailConfigured: boolean | null
  busy: boolean
  /** Why the last try was refused. */
  error: string | null
  onApprove: (input: ApproveInput) => void
  onCancel: () => void
  /** The form is no longer there, in whatever way: closed, or another one in its place. */
  onGone: () => void
}) {
  useEffect(() => onGone, [onGone])
  const [planId, setPlanId] = useState('')
  const [grantDays, setGrantDays] = useState('30')
  const [expiresDays, setExpiresDays] = useState('14')
  const [sendEmail, setSendEmail] = useState(false)

  const grant = Number(grantDays)
  const expires = Number(expiresDays)
  const valid =
    Number.isInteger(expires) &&
    expires >= 1 &&
    expires <= 30 &&
    (planId === '' || (Number.isInteger(grant) && grant >= 1 && grant <= 366))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!valid) return
    onApprove({
      planId: planId === '' ? null : planId,
      grantDays: grant,
      expiresDays: expires,
      sendEmail: mailConfigured === true && sendEmail,
    })
  }

  return (
    <Section title={`Approve ${request.email}`}>
      {plansError !== null ? <ReadFailed failure="failed" onRetry={onRetryPlans} message={plansError} /> : null}
      {error !== null ? <Notice kind="error">{error}</Notice> : null}
      <form onSubmit={submit} className="flex flex-col gap-2" aria-label="Approve this request">
        <SelectField
          label="Tier"
          value={planId}
          onChange={(e) => {
            setPlanId(e.target.value)
          }}
          hint="The plan the new account starts with. A plain invite gives the usual free start."
        >
          <option value="">No tier (plain invite)</option>
          {(plans ?? []).map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </SelectField>
        {planId !== '' ? (
          <Field
            label="Days the tier lasts"
            type="number"
            min={1}
            max={366}
            value={grantDays}
            onChange={(e) => {
              setGrantDays(e.target.value)
            }}
          />
        ) : null}
        <Field
          label="Invite valid for days"
          type="number"
          min={1}
          max={30}
          value={expiresDays}
          onChange={(e) => {
            setExpiresDays(e.target.value)
          }}
        />
        {mailConfigured === null ? null : mailConfigured ? (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => {
                setSendEmail(e.target.checked)
              }}
            />
            Email the code to the requester
          </label>
        ) : (
          <p className="m-0 text-muted" data-testid="mail-off">
            Mail is not set up on the server, so send the code to the requester yourself.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || !valid}>
            Approve and create code
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Section>
  )
}
