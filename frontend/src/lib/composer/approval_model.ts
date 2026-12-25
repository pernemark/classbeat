import type { ClassSummary } from '../../api/classes'
import type { SongList } from '../../api/songs'
import type { ClassStep } from './classStep_policy'

// What an approval names (ADR 0038 section 7, ADR 0043 section 3). The sheet keeps the one it was
// opened for and compares it with what the page holds, on every render and again at the press, so a
// sheet open over a list that changes cannot approve the old one. Pure.

export interface Approval {
  jobId: string
  listId: string
  contentHash: string
  /** The class's current revision (the sketch) the list was shown for. */
  classRevisionId: string | null
}

/** What approving now would name; null when no list waits. */
export function approvalOf(summary: ClassSummary, list: SongList | null): Approval | null {
  if (list === null || list.status !== 'waiting') return null
  const jobId = list.jobId ?? summary.songs.jobId
  if (jobId === null) return null
  return { jobId, listId: list.id, contentHash: list.contentHash, classRevisionId: summary.currentRevisionId }
}

export function sameApproval(a: Approval, b: Approval): boolean {
  return (
    a.jobId === b.jobId &&
    a.listId === b.listId &&
    a.contentHash === b.contentHash &&
    a.classRevisionId === b.classRevisionId
  )
}

/**
 * `closed`; `changed`: what it was opened for is no longer what waits, so it cannot approve any more;
 * `held`: the same list, but the step has to wait (`ClassStep.wait` says why); `open`: it may approve.
 */
export type SheetState = 'closed' | 'changed' | 'held' | 'open'

export function sheetState(opened: Approval | null, now: Approval | null, step: ClassStep): SheetState {
  if (opened === null) return 'closed'
  if (step.kind !== 'approve' || now === null || !sameApproval(opened, now)) return 'changed'
  return step.wait === null ? 'open' : 'held'
}
