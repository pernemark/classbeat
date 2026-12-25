import type { ClassSummary } from '../../api/classes'
import type { SongList } from '../../api/songs'
import type { SaveFlow } from '../../components/classes/useSaveFlow'
import { approvalOf } from '../../lib/composer/approval_model'
import type { WorkspaceState } from '../../lib/composer/chip'
import { classStep, rereadOf } from '../../lib/composer/classStep_policy'
import { pendingOf } from '../../lib/composer/driver'
import type { ComposerFlag } from './useComposerFlag'
import type { StoredMessages } from './usePendingMessages'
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
  stored: StoredMessages
  running: boolean
  /** The newest read of the class brought nothing. */
  readFailed: boolean
  /** Something may have changed the class since it was read. */
  behind: boolean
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
    sending: p.stored.sending,
    unsure: p.stored.unsure,
    checkFailed: p.stored.failure !== null,
    messagePending: p.stored.known ? pendingOf(p.stored.messages ?? []) !== null : null,
    approvable: now !== null,
    asked: p.actions.asked,
    // After a read that brought nothing the class on the page may be old, whether or not this page changed it.
    behind: p.behind || p.readFailed,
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
  return { step, sheet, press, reread: rereadOf(step, p.readFailed, p.behind, p.actions.late) }
}
