import { useState } from 'react'
import { getUser, type LedgerRow } from '../../api/admin'
import { refundCredit } from '../../api/adminUserWrites'
import { Notice, Section } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { WriteUnknown } from '../../components/WriteUnknown'
import { dayOf } from './format'
import { isReason } from './StepUp'
import { useAdminChange } from './useAdminChange'

const CELL = 'border-b border-line py-2 pr-4'

const STATES: Record<string, string> = {
  reserved: 'running',
  committed: 'used',
  released: 'given back',
  refunded: 'refunded',
}

/**
 * The user's credits of the last three months (ADR 0011 section 6) and the admin refund of a
 * used (`committed`) one (#221): a step-up write, asked to be confirmed first. Only a used
 * credit offers it; the server refuses every other (409, shown in words).
 */
export function Credits({ userId, ledger, onChanged }: { userId: string; ledger: LedgerRow[]; onChanged: () => void }) {
  const action = useAdminChange({ read: () => getUser(userId) })
  const [confirming, setConfirming] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const refund = (ledgerId: string) => {
    if (action.busy) return
    setDone(false)
    void action
      .send((listener) => refundCredit(userId, ledgerId, listener), {
        about: ledgerId,
        went: (seen) => seen.ledger.some((row) => row.id === ledgerId && row.state === 'refunded'),
        // Refunded already: by the earlier send of this, for all the page knows.
        already: (error, doubt) => doubt && isReason(error, 409, 'already_refunded'),
        done: () => {
          setConfirming(null)
          setDone(true)
          onChanged()
        },
      })
      .then((sent) => {
        if (sent === 'refused') setConfirming(null)
      })
  }

  return (
    <Section title="Credits, last three months">
      {action.error !== null ? <Notice kind="error">{action.error}</Notice> : null}
      <WriteUnknown write={action}>
        {done ? <Notice kind="success">Refunded. The class no longer counts this month.</Notice> : null}
      </WriteUnknown>
      {ledger.length === 0 ? (
        <p className="text-muted">No classes in these months.</p>
      ) : (
        <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Credits">
          <table className="w-full border-collapse text-left text-[0.9375rem]">
            <caption className="sr-only">Credits</caption>
            <thead className="text-muted">
              <tr>
                <th className={`${CELL} font-medium`}>Month</th>
                <th className={`${CELL} font-medium`}>Plan</th>
                <th className={`${CELL} font-medium`}>State</th>
                <th className={`${CELL} font-medium`}>Started</th>
                <th className={`${CELL} font-medium`}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((row) => (
                <tr key={row.id}>
                  <td className={CELL}>{row.period.slice(0, 7)}</td>
                  <td className={CELL}>{row.planId}</td>
                  <td className={CELL}>
                    {STATES[row.state] ?? row.state}
                    {row.reason !== null ? ` (${row.reason.replace(/_/g, ' ')})` : ''}
                  </td>
                  <td className={CELL}>{dayOf(row.createdAt)}</td>
                  <td className={CELL}>
                    {row.state !== 'committed' ? null : confirming === row.id ? (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <Button
                          variant="danger"
                          disabled={action.busy}
                          onClick={() => {
                            refund(row.id)
                          }}
                        >
                          Confirm refund
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={action.busy}
                          onClick={() => {
                            setConfirming(null)
                          }}
                        >
                          Cancel
                        </Button>
                      </span>
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={action.busy}
                        onClick={() => {
                          action.clear()
                          setDone(false)
                          setConfirming(row.id)
                        }}
                      >
                        Refund
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}
