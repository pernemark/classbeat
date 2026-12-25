import { useRef, useState, type FormEvent } from 'react'
import { getUser, type Entitlement, type UserDetail } from '../../api/admin'
import { grantEntitlement, type GrantInput } from '../../api/adminUserWrites'
import { SelectField } from '../../components/classes/fields'
import { Field, Notice } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { WriteUnknown } from '../../components/WriteUnknown'
import { adminText } from './noAnswerTexts'
import { endOfDay, FEATURES, PLANS } from './format'
import { findGrant } from './grantMatch'
import { useAdminChange } from './useAdminChange'

interface Sent {
  input: GrantInput
  /** The entitlements there were before it. */
  before: Set<string>
}

/**
 * Grants a plan or features. Every send makes another entitlement, so after one with no answer the page
 * looks for it before it sends any grant (`backend/.../admin/users.py`).
 */
export function Grant({
  userId,
  entitlements,
  onGranted,
  onSeen,
}: {
  userId: string
  entitlements: Entitlement[]
  onGranted: () => void
  onSeen: (user: UserDetail) => void
}) {
  const read = () => getUser(userId)
  const action = useAdminChange({ read, show: onSeen, sure: true })
  /** Sent, and not known to have arrived. */
  const doubted = useRef(new Set<Sent>())
  /** Entitlements seen after a grant: the list on screen may not hold them yet. */
  const known = useRef(new Set<string>())
  const [plan, setPlan] = useState<string>(PLANS[0].id)
  const [features, setFeatures] = useState<string[]>([])
  const [ends, setEnds] = useState('')
  const [note, setNote] = useState('')
  /** An earlier one was found there, so this one was not sent. */
  const [found, setFound] = useState(false)

  /** Whether `one` is among `rows`. Its entitlement is then its own, and answers no other doubt. */
  const settled = (one: Sent, rows: Entitlement[]) => {
    const row = findGrant(rows, one.input, one.before)
    if (row === undefined) return false
    doubted.current.delete(one)
    for (const other of doubted.current) other.before.add(row.id)
    return true
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const planId = plan === '' ? null : plan
    if ((planId === null && features.length === 0) || action.busy) return
    const input: GrantInput = {
      planId,
      features,
      endsAt: ends === '' ? null : endOfDay(ends),
      note: note.trim() === '' ? null : note.trim(),
    }
    const mine: Sent = { input, before: new Set([...entitlements.map((item) => item.id), ...known.current]) }
    let there: Sent[] = []
    let looked: Entitlement[] = []
    setFound(false)
    void action
      .send(
        async (listener) => {
          doubted.current.delete(mine) // the second try after a two-factor code: the first was refused
          // Any grant waits for a look at those with no answer, whatever was edited since. A form that is
          // left meanwhile sends nothing (`useAdminSend`).
          if (doubted.current.size > 0) {
            looked = (await read()).entitlements
            there = [...doubted.current].filter((one) => settled(one, looked))
            if (there.length > 0) return null
          }
          doubted.current.add(mine)
          return grantEntitlement(userId, input, listener)
        },
        {
          about: JSON.stringify(input),
          went: (seen) => findGrant(seen.entitlements, input, mine.before) !== undefined,
          done: (answer, seen) => {
            setFound(there.length > 0)
            if (seen !== null) settled(mine, seen.entitlements)
            for (const item of seen?.entitlements ?? looked) known.current.add(item.id)
            if (answer !== null) {
              doubted.current.delete(mine)
              known.current.add(answer.id)
              for (const one of doubted.current) one.before.add(answer.id)
            }
            // Only what is there is cleared: another grant in the form, or what was typed since, is kept.
            if (there.length === 0 || there.some((one) => JSON.stringify(one.input) === JSON.stringify(input))) {
              setNote((now) => (now.trim() === (input.note ?? '') ? '' : now))
              setEnds((now) => (now === ends ? '' : now))
              setFeatures((now) => (now === features ? [] : now))
            }
            onGranted()
          },
        },
      )
      .then((sent) => {
        if (sent === 'refused') doubted.current.delete(mine)
      })
  }

  return (
    <form onSubmit={submit} className="mb-4 flex flex-col gap-2" aria-label="Grant">
      {action.error !== null ? <Notice kind="error">{action.error}</Notice> : null}
      <WriteUnknown write={action} texts={{ lost: () => adminText('unknown.admin.grant.lost') }}>
        {found ? <Notice kind="success">{adminText('unknown.admin.grant.there')}</Notice> : null}
      </WriteUnknown>
      <SelectField
        label="Plan"
        value={plan}
        onChange={(e) => {
          setPlan(e.target.value)
        }}
      >
        {PLANS.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
        <option value="">No plan (features only)</option>
      </SelectField>
      {FEATURES.map((item) => (
        <label key={item.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={features.includes(item.id)}
            onChange={(e) => {
              const on = e.target.checked
              setFeatures((now) => (on ? [...now, item.id] : now.filter((f) => f !== item.id)))
            }}
          />
          {item.name}
        </label>
      ))}
      <Field
        label="Ends on (optional)"
        type="date"
        value={ends}
        onChange={(e) => {
          setEnds(e.target.value)
        }}
      />
      <Field
        label="Note (optional, admins only)"
        maxLength={200}
        value={note}
        onChange={(e) => {
          setNote(e.target.value)
        }}
      />
      <div>
        <Button type="submit" disabled={action.busy || (plan === '' && features.length === 0)}>
          Grant
        </Button>
      </div>
    </form>
  )
}
