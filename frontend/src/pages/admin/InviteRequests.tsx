import { useState } from 'react'
import {
  DECLINE_MAX,
  PENDING_CAP,
  type InviteRequest,
  type Issued,
  type RequestState,
} from '../../api/adminInviteRequests'
import { Notice, Section } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { SegmentedControl } from '../../components/ui/segmented-control'
import { WriteUnknown } from '../../components/WriteUnknown'
import { adminText } from './noAnswerTexts'
import { ApproveRequest } from './ApproveRequest'
import { OneTimeCode } from './OneTimeCode'
import { OneTimeUnknown } from './OneTimeUnknown'
import { Pager } from './Pager'
import { RequestTable } from './RequestTable'
import { APPROVAL_TEXTS, useApproval } from './useApproval'
import { useDecline, type DeclineNote } from './useDecline'
import { useRequests, useSettingsFacts } from './useInviteRequests'
import { NoticeIcon } from '../../components/NoticeIcon'

// Several requests are declined one by one, so "nothing happened" may be untrue of some of them.
const DECLINE_TEXTS = {
  late: (params: Record<string, string>) => adminText('unknown.admin.declined.late', params),
  lost: () => adminText('unknown.admin.declined.lost'),
}

const TABS = [
  { value: 'pending', label: 'Pending' },
  { value: 'issued', label: 'Issued' },
  { value: 'declined', label: 'Declined' },
] as const

function deliveryNote(issued: Issued): string {
  const to = issued.request.email
  if (issued.email === 'queued') return `The code is also being emailed to ${to}.`
  if (issued.email === 'mail_off') {
    return `Mail is not set up on the server, so nothing was emailed. Send this code to ${to} yourself.`
  }
  return `Send this code to ${to} yourself.`
}

function requestsWord(n: number): string {
  return n === 1 ? '1 request' : `${String(n)} requests`
}

/**
 * Invite requests (ADR 0033): who asked for an invite, and the admin's decision. Approving makes
 * one invite code, optionally with a tier, and shows it once. Declining, one request or the
 * selected ones on this page (at most `DECLINE_MAX`), asks first: it cannot be undone. The list
 * is one page at a time; the server counts the whole pending queue against its cap (#989).
 */
export function InviteRequests() {
  const facts = useSettingsFacts()
  const [state, setState] = useState<RequestState>('pending')
  const [offset, setOffset] = useState(0)
  const [approving, setApproving] = useState<InviteRequest | null>(null)
  // Each one until it is closed: an answer that comes late must not take another code off the screen.
  const [issued, setIssued] = useState<Issued[]>([])
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState<InviteRequest[] | null>(null)
  const [note, setNote] = useState<DeclineNote | null>(null)
  const list = useRequests(state, offset)

  const refresh = () => {
    setSelected(new Set())
    list.reload()
  }

  const declining = useDecline({
    reload: list.reload,
    onDeclined: (made) => {
      setNote(made)
      refresh()
    },
  })
  /** Closes the form only if it is still the one for that request: an answer may come late. */
  const closeForm = (id: string) => {
    setApproving((open) => (open?.id === id ? null : open))
  }
  const approval = useApproval({
    reload: list.reload,
    onStale: (id, words) => {
      // Decided meanwhile (#994): close the form, say so here and show the current queue.
      closeForm(id)
      setNote({ kind: 'error', text: words })
      refresh()
    },
    onIssued: (made) => {
      closeForm(made.request.id)
      setIssued((now) => [made, ...now])
      refresh()
    },
  })
  const decline = (requests: InviteRequest[]) => {
    setConfirming(null)
    setNote(null)
    declining.decline(requests)
  }

  const rows = list.items
  const pending = state === 'pending'
  const chosen = (rows ?? []).filter((r) => selected.has(r.id)).slice(0, DECLINE_MAX)
  return (
    <div className="flex flex-col gap-4">
      {issued.map((made) => (
        <OneTimeCode
          key={made.code}
          shown={{ what: 'invite', code: made.code }}
          onDone={() => {
            setIssued((now) => now.filter((other) => other.code !== made.code))
          }}
        >
          <p className="m-0 mb-3">{deliveryNote(made)}</p>
        </OneTimeCode>
      ))}
      <OneTimeUnknown write={approval} texts={APPROVAL_TEXTS} params={approval.params} />
      {approving !== null ? (
        <ApproveRequest
          key={approving.id}
          request={approving}
          plans={facts.plans}
          plansError={facts.error}
          mailConfigured={facts.mailConfigured}
          onCancel={() => {
            setApproving(null)
          }}
          busy={approval.busy}
          error={approval.error}
          onGone={approval.withdraw}
          onApprove={(input) => {
            setNote(null)
            approval.approve(approving, input)
          }}
        />
      ) : null}
      <Section title="Invite requests">
        <SegmentedControl<RequestState>
          aria-label="Show requests"
          value={state}
          options={TABS}
          onValueChange={(value) => {
            setState(value)
            setOffset(0)
            setApproving(null)
            setConfirming(null)
            setSelected(new Set())
          }}
          className="mb-4"
        />
        {pending && list.pending !== null ? (
          <p className="m-0 mb-3" data-testid="queue-state">
            Pending: {list.pending} of {PENDING_CAP}.{' '}
            {list.pending >= PENDING_CAP
              ? 'The queue is full, so new requests are not stored until some are decided.'
              : null}
          </p>
        ) : null}
        {note !== null ? <Notice kind={note.kind}>{note.text}</Notice> : null}
        {declining.error !== null ? <Notice kind="error">{declining.error}</Notice> : null}
        <WriteUnknown write={declining} texts={DECLINE_TEXTS}>
          {/* The note above says what became of it. */}
          <></>
        </WriteUnknown>
        {list.error !== null ? <Notice kind="error">{list.error}</Notice> : null}
        {confirming !== null ? (
          <div className="notice mb-3" data-kind="warning" role="group" aria-label="Confirm the decline">
            <NoticeIcon kind="warning" />
            <p className="m-0 mb-2">
              {confirming.length === 1
                ? `Decline the request from ${confirming[0]?.email ?? ''}?`
                : `Decline ${requestsWord(confirming.length)}?`}{' '}
              This cannot be undone.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={declining.busy}
                onClick={() => {
                  decline(confirming)
                }}
              >
                Yes, decline
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setConfirming(null)
                }}
              >
                Keep
              </Button>
            </div>
          </div>
        ) : null}
        {pending && chosen.length > 0 && confirming === null ? (
          <div className="mb-3">
            <Button
              variant="secondary"
              disabled={declining.busy}
              onClick={() => {
                setConfirming(chosen)
              }}
            >
              Decline selected ({chosen.length})
            </Button>
          </div>
        ) : null}
        {rows === null && list.error === null ? <p>Loading</p> : null}
        {rows !== null && rows.length === 0 ? <p className="text-muted">No {state} requests.</p> : null}
        {rows !== null && rows.length > 0 ? (
          <RequestTable
            label={`${state} requests`}
            rows={rows}
            pending={pending}
            plans={facts.plans}
            busy={declining.busy}
            selected={selected}
            onSelect={(ids, on) => {
              setSelected((before) => {
                const after = new Set(before)
                for (const id of ids) {
                  if (on) after.add(id)
                  else after.delete(id)
                }
                return after
              })
            }}
            onApprove={(request) => {
              setConfirming(null)
              setNote(null)
              approval.clear()
              setApproving(request)
            }}
            onDecline={(request) => {
              setConfirming([request])
            }}
          />
        ) : null}
        <Pager
          offset={offset}
          nextOffset={list.next}
          setOffset={(n) => {
            setSelected(new Set())
            setConfirming(null) // a confirmation names requests of the page it was asked on (#994)
            setOffset(n)
          }}
        />
      </Section>
    </div>
  )
}
