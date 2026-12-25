import { useRef, useState, type FormEvent } from 'react'
import { createInvite, disableInvite, listInvites, type Invite } from '../../api/adminCodes'
import { Field, Notice, Section } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { Chip } from '../../components/ui/chip'
import { WriteUnknown } from '../../components/WriteUnknown'
import { CELL, findRow, newestIds, person, stateTone, useList } from './codesList'
import { dayOf } from './format'
import { OneTimeUnknown, type TraceTexts } from './OneTimeUnknown'
import { Pager } from './Pager'
import { isReason } from './StepUp'
import { useAdminChange } from './useAdminChange'
import { useOneTimeWrite } from './useOneTimeWrite'

const loadInvites = (offset: number, signal?: AbortSignal) =>
  listInvites(offset, signal).then((page) => ({ items: page.invites, nextOffset: page.nextOffset }))

const TEXTS: TraceTexts = {
  there: ['unknown.admin.invite.there.late', 'unknown.admin.invite.there.lost'],
  not: ['unknown.admin.invite.not.late', 'unknown.admin.invite.not.lost'],
  look: ['unknown.admin.invite.look.late', 'unknown.admin.invite.look.lost'],
}

export function InviteCodes({ onCreated }: { onCreated: (code: string) => void }) {
  const list = useList<Invite>(loadInvites)
  const [days, setDays] = useState('7')
  const newest = () => {
    list.setOffset(0)
    list.reload()
  }
  const creating = useOneTimeWrite({ read: () => loadInvites(0), show: newest, guard: true })
  const target = useRef({ id: '', offset: 0 })
  const made = useRef(new Set<string>())
  const disabling = useAdminChange({ read: () => findRow(loadInvites, target.current.offset, target.current.id) })

  const create = (event: FormEvent) => {
    event.preventDefault()
    const value = Number(days)
    if (!Number.isInteger(value) || value < 1 || value > 365) return
    const known = newestIds(list, made.current)
    void creating.send({
      task: (listener) => createInvite(value, listener),
      judge: (page) => (known === null ? 'look' : page.items.some((item) => !known.has(item.id)) ? 'there' : 'not'),
      done: (answer) => {
        made.current.add(answer.item.id)
        onCreated(answer.code)
        list.reload()
      },
    })
  }

  const disable = (id: string) => {
    if (disabling.busy) return
    target.current = { id, offset: list.shown }
    void disabling
      .send((listener) => disableInvite(id, listener), {
        about: id,
        // Disabling ends it now (`auth/accounts.py`), so it reads as expired.
        went: (invite) => invite.state === 'expired',
        already: (error, doubt) => doubt && isReason(error, 409, 'already_expired'),
        done: list.reload,
      })
      .then((sent) => {
        if (sent === 'refused') list.reload()
      })
  }

  return (
    <Section title="Invites">
      {creating.error !== null ? <Notice kind="error">{creating.error}</Notice> : null}
      <OneTimeUnknown write={creating} texts={TEXTS} />
      {disabling.error !== null ? <Notice kind="error">{disabling.error}</Notice> : null}
      <WriteUnknown write={disabling} />
      <form onSubmit={create} className="mb-4 flex flex-wrap items-end gap-2" aria-label="Create an invite">
        <Field
          label="Valid for days"
          type="number"
          min={1}
          max={365}
          value={days}
          onChange={(e) => {
            setDays(e.target.value)
          }}
        />
        <Button type="submit" disabled={creating.busy}>
          Create invite
        </Button>
      </form>
      {list.error !== null ? <Notice kind="error">{list.error}</Notice> : null}
      {list.items === null && list.error === null ? <p>Loading</p> : null}
      {list.items !== null && list.items.length === 0 ? <p className="text-muted">No invites yet.</p> : null}
      {list.items !== null && list.items.length > 0 ? (
        <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Invites">
          <table className="w-full border-collapse text-left text-[0.9375rem]">
            <thead className="text-muted">
              <tr>
                <th className={`${CELL} font-medium`}>State</th>
                <th className={`${CELL} font-medium`}>Created by</th>
                <th className={`${CELL} font-medium`}>Used by</th>
                <th className={`${CELL} font-medium`}>Expires</th>
                <th className={`${CELL} font-medium`}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((invite) => (
                <tr key={invite.id}>
                  <td className={CELL}>
                    <Chip tone={stateTone(invite.state)}>{invite.state}</Chip>
                  </td>
                  <td className={CELL}>{person(invite.createdBy, 'the command line')}</td>
                  <td className={CELL}>
                    {person(invite.usedBy, '')}
                    {invite.usedAt !== null ? ` on ${dayOf(invite.usedAt)}` : ''}
                  </td>
                  <td className={CELL}>{dayOf(invite.expiresAt)}</td>
                  <td className={CELL}>
                    {invite.state === 'active' ? (
                      <Button
                        variant="ghost"
                        disabled={disabling.busy}
                        onClick={() => {
                          disable(invite.id)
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
