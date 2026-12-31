import { ChevronDown } from 'lucide-react'
import type { DraftInterval } from '../../api/draftTypes'
import { useT } from '../../i18n/I18n'
import { clock } from '../../lib/workout'

/**
 * A part's cues, closed until asked for: the ride's light has room for one line, so a cue cut there is read
 * here, as the classic page's list shows it. Cues are model text, shown as plain text.
 */
export function PartCues({ startSec, intervals }: { startSec: number; intervals: readonly DraftInterval[] }) {
  const t = useT()
  if (!intervals.some((interval) => interval.cue !== '')) return null
  const rows = intervals.map((interval, index) => ({
    at: intervals.slice(0, index).reduce((sum, before) => sum + before.sec, startSec),
    zone: interval.zone,
    cue: interval.cue,
  }))
  return (
    <details className="group pl-15">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium hover:underline [&::-webkit-details-marker]:hidden">
        {t('class.column.cue')}
        <ChevronDown aria-hidden="true" size={16} className="text-muted transition-transform group-open:rotate-180" />
      </summary>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[0.9375rem]">
        {rows.map((row) => (
          <li key={row.at} className="break-words">
            <span className="tabular-nums text-muted">
              {clock(row.at)} · {t('class.column.zone')} {row.zone}
            </span>
            {row.cue === '' ? null : <span className="block">{row.cue}</span>}
          </li>
        ))}
      </ul>
    </details>
  )
}
