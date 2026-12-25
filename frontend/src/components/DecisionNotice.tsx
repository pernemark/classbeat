import type { ReactNode } from 'react'
import type { useDecision } from '../hooks/useDecision'
import { Notice } from './forms'
import { WriteUnknown } from './WriteUnknown'

const TEXTS = { late: 'unknown.decision.late', lost: 'unknown.decision.lost', unread: 'unknown.decision.unread' } as const

/** What came of Check again or Do it anyway (`useDecision`). `outcome`: the panel's own notice of it, if any. */
export function DecisionNotice({ decision, outcome }: { decision: ReturnType<typeof useDecision>; outcome: ReactNode }) {
  return (
    <>
      <WriteUnknown write={decision.write} texts={TEXTS} check="unknown.look">
        {outcome ?? <></>}
      </WriteUnknown>
      {decision.error ? <Notice kind="error">{decision.error}</Notice> : null}
    </>
  )
}
