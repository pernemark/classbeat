import { useRef, useState } from 'react'
import { adminError } from '../../api/admin'
import { approveInviteRequest, stillPending, type ApproveInput, type InviteRequest, type Issued } from '../../api/adminInviteRequests'
import { adminText } from './noAnswerTexts'
import type { TraceTexts } from './OneTimeUnknown'
import { isReason } from './StepUp'
import { useOneTimeWrite } from './useOneTimeWrite'

export const APPROVAL_TEXTS: TraceTexts = {
  there: ['unknown.admin.approve.there.late', 'unknown.admin.approve.there.lost'],
  not: ['unknown.admin.approve.not.late', 'unknown.admin.approve.not.lost'],
}

const STALE = 'That request was decided meanwhile. The list now shows the current queue.'

/**
 * The approval of one invite request. It lives with the list, not with the form: the code in a late
 * answer is shown also when the form was closed (`withdraw` keeps back only what is not sent yet). A request is decided once (`admin/invite_requests.py`,
 * the row is locked), so with no answer it may be approved again while it still waits.
 */
export function useApproval({
  onIssued,
  onStale,
  reload,
}: {
  onIssued: (issued: Issued) => void
  /** The request with `id` was decided meanwhile; `words` say what is known. */
  onStale: (id: string, words: string) => void
  reload: () => void
}) {
  const target = useRef('')
  const [email, setEmail] = useState('')
  /** Sent with no answer yet or none at all. */
  const doubted = useRef(new Set<string>())
  const write = useOneTimeWrite({ read: async () => (await stillPending([target.current])).size > 0, show: reload })

  const approve = (request: InviteRequest, input: ApproveInput) => {
    if (write.busy) return
    const { id } = request
    target.current = id
    setEmail(request.email)
    void write.send({
      task: async (listener) => {
        try {
          return await approveInviteRequest(id, input, listener)
        } catch (error) {
          if (!isReason(error, 409, 'already_decided')) throw error
          onStale(id, doubted.current.has(id) ? adminText('unknown.admin.approve.there.lost', { email: request.email }) : STALE)
          return null
        }
      },
      judge: (pending) => (pending ? 'not' : 'there'),
      unknown: () => {
        doubted.current.add(id)
      },
      done: (issued) => {
        if (issued !== null) onIssued(issued)
      },
      describe: adminError,
    })
  }

  return { ...write, approve, params: { email } }
}
