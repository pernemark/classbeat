import { useRef, useState, type FormEvent } from 'react'
import { getUser, type Entitlement, type UserDetail } from '../../api/admin'
import { grantEntitlement, type GrantInput } from '../../api/adminUserWrites'
import { SelectField } from '../../components/classes/fields'
import { Field, Notice } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { WriteUnknown } from '../../components/WriteUnknown'
import { useT } from '../../i18n/I18n'
import { adminText } from './noAnswerTexts'
import { endOfDay, FEATURES, PLANS } from './format'
import { isSameGrant } from './grantMatch'
import { useAdminChange } from './useAdminChange'

/**
 * Grants a plan or features. Every send makes another entitlement, so one with no answer is looked for
 * before the same may be sent again, and looked for once more when it is (`backend/.../admin/users.py`).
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
  /** What was sent with no answer yet or none at all, and the entitlements there were before it. */
  const open = useRef(new Map<string, ReadonlySet<string>>())
  const [plan, setPlan] = useState<string>(PLANS[0].id)
  const [features, setFeatures] = useState<string[]>([])
  const [ends, setEnds] = useState('')
  const [note, setNote] = useState('')
  /** A second try found the first one there and sent nothing. */
  const [found, setFound] = useState(false)
  const t = useT()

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
    const about = JSON.stringify(input)
    const again = open.current.has(about)
    const before = open.current.get(about) ?? new Set(entitlements.map((item) => item.id))
    open.current.set(about, before)
    setFound(false)
    const went = (seen: UserDetail) => isSameGrant(seen.entitlements, input, before)
    void action
      .send(
        async (listener) => {
          // The earlier one may have arrived after it was looked for.
          if (again && went(await read())) return null
          return grantEntitlement(userId, input, listener)
        },
        {
          about,
          went,
          done: (answer) => {
            setFound(again && answer === null)
            open.current.delete(about)
            // Only what was sent is cleared: what was typed since is kept.
            setNote((now) => (now.trim() === (input.note ?? '') ? '' : now))
            setEnds((now) => (now === ends ? '' : now))
            setFeatures((now) => (now === features ? [] : now))
            onGranted()
          },
        },
      )
      .then((sent) => {
        if (sent === 'refused' && !again) open.current.delete(about)
      })
  }

  return (
    <form onSubmit={submit} className="mb-4 flex flex-col gap-2" aria-label="Grant">
      {action.error !== null ? <Notice kind="error">{action.error}</Notice> : null}
      <WriteUnknown write={action} texts={{ lost: () => adminText('unknown.admin.grant.lost') }}>
        {found ? <Notice kind="success">{t('unknown.write.went')}</Notice> : null}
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
