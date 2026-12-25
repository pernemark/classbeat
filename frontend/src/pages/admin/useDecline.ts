import { useRef } from 'react'
import { declineInviteRequest, declineInviteRequests, stillPending, type InviteRequest } from '../../api/adminInviteRequests'
import { useT } from '../../i18n/I18n'
import { isReason } from './StepUp'
import { useAdminChange } from './useAdminChange'

export interface DeclineNote {
  kind: 'success' | 'error'
  text: string
}

function requestsWord(n: number): string {
  return n === 1 ? '1 request' : `${String(n)} requests`
}

/** Declines one request or several. A request is decided once, so doing it again does no harm. */
export function useDecline({ onDeclined, reload }: { onDeclined: (note: DeclineNote) => void; reload: () => void }) {
  const t = useT()
  const targets = useRef<string[]>([])
  const action = useAdminChange({ read: () => stillPending(targets.current), show: reload })

  const decline = (requests: InviteRequest[]) => {
    if (action.busy) return
    const ids = requests.map((r) => r.id)
    targets.current = ids
    // One request keeps its own route (a 409 says it was decided); several go in one call that
    // skips the ones decided meanwhile.
    const [only] = requests
    void action
      .send(
        async (listener) => {
          if (requests.length !== 1 || only === undefined) return declineInviteRequests(ids, listener)
          const declined = await declineInviteRequest(only.id, listener)
          return { declined: [declined.id], skipped: [] as string[] }
        },
        {
          about: ids.join(),
          went: (pending) => pending.size === 0,
          already: (error, doubt) => doubt && isReason(error, 409, 'already_decided'),
          done: (answer) => {
            const skipped = answer?.skipped.length ?? 0
            onDeclined({
              kind: 'success',
              // With no answer the page knows only that none is waiting, not who decided it.
              text:
                answer === null
                  ? t('unknown.admin.declined.gone')
                  : `Declined ${requestsWord(answer.declined.length)}.` +
                    (skipped > 0 ? ` ${requestsWord(skipped)} had been decided already.` : ''),
            })
          },
        },
      )
      .then((sent) => {
        if (sent === 'refused') reload()
      })
  }

  return { ...action, decline }
}
