import { useRef, useState, type FormEvent } from 'react'
import { createCode, disableCode, listCodes, type RedeemCode } from '../../api/adminCodes'
import { SelectField } from '../../components/classes/fields'
import { Field, Notice, Section } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { Chip } from '../../components/ui/chip'
import { WriteUnknown } from '../../components/WriteUnknown'
import { CELL, findRow, newestIds, stateTone, useList } from './codesList'
import { dayOf, endOfDay, FEATURES, PLANS } from './format'
import { OneTimeUnknown, type TraceTexts } from './OneTimeUnknown'
import { Pager } from './Pager'
import { isReason } from './StepUp'
import { useAdminChange } from './useAdminChange'
import { useOneTimeWrite } from './useOneTimeWrite'

const loadCodes = (offset: number, signal?: AbortSignal) =>
  listCodes(offset, signal).then((page) => ({ items: page.codes, nextOffset: page.nextOffset }))

const TEXTS: TraceTexts = {
  there: ['unknown.admin.code.there.late', 'unknown.admin.code.there.lost'],
  not: ['unknown.admin.code.not.late', 'unknown.admin.code.not.lost'],
  look: ['unknown.admin.code.look.late', 'unknown.admin.code.look.lost'],
}

export function RedeemCodes({ onCreated }: { onCreated: (code: string) => void }) {
  const list = useList<RedeemCode>(loadCodes)
  const newest = () => {
    list.setOffset(0)
    list.reload()
  }
  const creating = useOneTimeWrite({ read: () => loadCodes(0), show: newest, guard: true })
  const target = useRef({ id: '', offset: 0 })
  const made = useRef(new Set<string>())
  const disabling = useAdminChange({ read: () => findRow(loadCodes, target.current.offset, target.current.id) })
  const [label, setLabel] = useState('')
  const [plan, setPlan] = useState<string>(PLANS[0].id)
  const [features, setFeatures] = useState<string[]>([])
  const [grantDays, setGrantDays] = useState('30')
  const [uses, setUses] = useState('10')
  const [expires, setExpires] = useState('')

  const valid =
    label.trim() !== '' &&
    (plan !== '' || features.length > 0) &&
    endOfDay(expires) !== null &&
    Number.isInteger(Number(grantDays)) &&
    Number.isInteger(Number(uses))

  const create = (event: FormEvent) => {
    event.preventDefault()
    const expiresAt = endOfDay(expires)
    if (!valid || expiresAt === null) return
    const input = {
      label: label.trim(),
      planId: plan === '' ? null : plan,
      features,
      grantDays: Number(grantDays),
      maxRedemptions: Number(uses),
      expiresAt,
    }
    const known = newestIds(list, made.current)
    void creating.send({
      task: (listener) => createCode(input, listener),
      judge: (page) =>
        known === null
          ? 'look'
          : page.items.some((item) => !known.has(item.id) && item.label === input.label)
            ? 'there'
            : 'not',
      done: (answer) => {
        made.current.add(answer.item.id)
        // Only the label that was sent: one typed since is kept.
        setLabel((now) => (now.trim() === input.label ? '' : now))
        onCreated(answer.code)
        list.reload()
      },
    })
  }

  const disable = (id: string) => {
    if (disabling.busy) return
    target.current = { id, offset: list.shown }
    void disabling
      .send((listener) => disableCode(id, listener), {
        about: id,
        went: (code) => code.disabledAt !== null,
        already: (error, doubt) => doubt && isReason(error, 409, 'already_disabled'),
        done: list.reload,
      })
      .then((sent) => {
        if (sent === 'refused') list.reload()
      })
  }

  return (
    <Section title="Redeem codes">
      {creating.error !== null ? <Notice kind="error">{creating.error}</Notice> : null}
      <OneTimeUnknown write={creating} texts={TEXTS} />
      {disabling.error !== null ? <Notice kind="error">{disabling.error}</Notice> : null}
      <WriteUnknown write={disabling} />
      <form onSubmit={create} className="mb-4 flex flex-col gap-2" aria-label="Create a redeem code">
        <Field
          label="Label"
          maxLength={80}
          value={label}
          onChange={(e) => {
            setLabel(e.target.value)
          }}
        />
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
          label="Days it grants"
          type="number"
          min={1}
          max={366}
          value={grantDays}
          onChange={(e) => {
            setGrantDays(e.target.value)
          }}
        />
        <Field
          label="How many people can use it"
          type="number"
          min={1}
          max={1000}
          value={uses}
          onChange={(e) => {
            setUses(e.target.value)
          }}
        />
        <Field
          label="Can be redeemed until"
          type="date"
          value={expires}
          onChange={(e) => {
            setExpires(e.target.value)
          }}
        />
        <div>
          <Button type="submit" disabled={creating.busy || !valid}>
            Create redeem code
          </Button>
        </div>
      </form>
      {list.error !== null ? <Notice kind="error">{list.error}</Notice> : null}
      {list.items === null && list.error === null ? <p>Loading</p> : null}
      {list.items !== null && list.items.length === 0 ? <p className="text-muted">No redeem codes yet.</p> : null}
      {list.items !== null && list.items.length > 0 ? (
        <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Redeem codes">
          <table className="w-full border-collapse text-left text-[0.9375rem]">
            <thead className="text-muted">
              <tr>
                <th className={`${CELL} font-medium`}>Label</th>
                <th className={`${CELL} font-medium`}>Grants</th>
                <th className={`${CELL} font-medium`}>Used</th>
                <th className={`${CELL} font-medium`}>Until</th>
                <th className={`${CELL} font-medium`}>State</th>
                <th className={`${CELL} font-medium`}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((code) => (
                <tr key={code.id}>
                  <td className={CELL}>{code.label}</td>
                  <td className={CELL}>
                    {code.planId ?? 'features only'}
                    {code.features.length > 0 ? ` + ${code.features.join(', ')}` : ''} for {code.grantDays} days
                  </td>
                  <td className={CELL}>
                    {code.redeemedCount} of {code.maxRedemptions}
                  </td>
                  <td className={CELL}>{dayOf(code.expiresAt)}</td>
                  <td className={CELL}>
                    <Chip tone={stateTone(code.state)}>{code.state.replace(/_/g, ' ')}</Chip>
                  </td>
                  <td className={CELL}>
                    {code.disabledAt === null ? (
                      <Button
                        variant="ghost"
                        disabled={disabling.busy}
                        onClick={() => {
                          disable(code.id)
                        }}
                      >
                        Disable
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <Pager offset={list.offset} nextOffset={list.nextOffset} setOffset={list.setOffset} />
    </Section>
  )
}
