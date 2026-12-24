import type { ClassSummary } from '../../api/classes'
import type { PendingMessage } from '../../api/pendingMessages'
import type { SongList } from '../../api/songs'
import type { SaveFlow } from '../../components/classes/useSaveFlow'
import { approvalOf } from '../../lib/composer/approval_model'
import type { WorkspaceState } from '../../lib/composer/chip'
import { classStep, rereadOf } from '../../lib/composer/classStep_policy'
import { pendingOf } from '../../lib/composer/driver'
import type { ComposerFlag } from './useComposerFlag'
import { useApproveSheet } from './useApproveSheet'
import type { useListActions } from './useListActions'

/**
 * The class's next step and what its one button does (ADR 0043 section 3): it opens the approval
 * sheet or the save's confirmation, and never writes. `classStep` decides; this gathers what it reads.
 */
export function useClassStep(p: {
  summary: ClassSummary
  chip: WorkspaceState
  currentOrigin: string | null
  list: SongList | null
  /** The waiting list could not be read. */
  listUnread: boolean
  flag: Exclude<ComposerFlag, 'loading'>
  messages: readonly PendingMessage[] | null
  checkFailed: boolean
  running: boolean
  /** The newest read of the class brought nothing. */
  readFailed: boolean
  actions: ReturnType<typeof useListActions>
  save: SaveFlow
}) {
  const now = approvalOf(p.summary, p.list)
  const step = classStep({
    chip: p.chip,
    currentOrigin: p.currentOrigin,
    listWaits: p.list?.status === 'waiting',
    listUnread: p.listUnread,
    paused: p.flag === 'off',
    unchecked: p.flag === 'unknown',
    messagePending: p.messages === null ? null : pendingOf(p.messages) !== null,
    checkFailed: p.checkFailed,
    approvable: now !== null,
    replaced: p.actions.replaced,
    approving: p.actions.approving,
    accepted: p.actions.accepted,
    running: p.running,
    flow: p.save,
  })
  const sheet = useApproveSheet(now, step, { send: p.actions.onApprove, clear: p.actions.clearApprove })
  const press = () => {
    if (step.kind === 'none' || step.wait !== null) return
    if (step.kind === 'approve') sheet.open()
    else if (step.kind === 'save') p.save.setMode('save')
    else p.save.setMode(p.save.updateOverwrites ? 'overwrite' : 'update')
  }
  return { step, sheet, press, reread: rereadOf(step, p.readFailed, p.actions.readSince) }
}
