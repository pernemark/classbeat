import type { ClassSummary } from '../../api/classes'
import type { SongList } from '../../api/songs'
import type { SaveFlow } from '../../components/classes/useSaveFlow'
import type { WaysOn } from '../../components/composer/StepWaitNotice'
import { approvalOf } from '../../lib/composer/approval_model'
import type { WorkspaceState } from '../../lib/composer/chip'
import { classStep, rereadOf, type StepAsk } from '../../lib/composer/classStep_policy'
import { pendingOf } from '../../lib/composer/driver'
import type { ReadFailure } from '../../lib/readState'
import type { ComposerFlag } from './useComposerFlag'
import type { StoredMessages } from './usePendingMessages'
import { useApproveSheet } from './useApproveSheet'
import type { useListActions } from './useListActions'

/**
 * The class's next step and what its one button does (ADR 0043 section 3): it opens the approval sheet, the
 * save's confirmation or the MOWL sign-in, or starts the search or the design; it never writes to an
 * account. `classStep` decides; this gathers what it reads.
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
  /** What the class waits for from the user (a connection, or a press), and what the press does. */
  ask?: StepAsk | null
  onAsk?: (ask: StepAsk) => void
  /** The newest read of the class: why it brought nothing, and whether something may have changed the class since (`behind`). */
  read: { failure: ReadFailure | null; reading: boolean; behind: boolean; retry: () => void }
  onRetryFlag: () => void
  sendAgain: () => void
  actions: ReturnType<typeof useListActions>
  save: SaveFlow
}) {
  const readFailed = p.read.failure !== null
  const now = approvalOf(p.summary, p.list)
  const step = classStep({
    chip: p.chip,
    currentOrigin: p.currentOrigin,
    listWaits: p.list?.status === 'waiting',
    listUnread: p.listUnread,
    paused: p.flag === 'off',
    unchecked: p.flag === 'unknown',
    sending: p.stored.sending,
    lost: p.stored.lost,
    checkFailed: p.stored.failure !== null,
    messagePending: p.stored.known ? pendingOf(p.stored.messages ?? []) !== null : null,
    approvable: now !== null,
    asked: p.actions.asked,
    // After a read that brought nothing the class on the page may be old, whether or not this page changed it.
    behind: p.read.behind || readFailed,
    running: p.running,
    ask: p.ask ?? null,
    flow: p.save,
  })
  const sheet = useApproveSheet(now, step, { send: p.actions.onApprove, clear: p.actions.clearApprove })
  const press = () => {
    if (step.kind === 'none' || step.wait !== null) return
    if (step.kind === 'ask') p.onAsk?.(step.ask)
    else if (step.kind === 'approve') sheet.open()
    else if (step.kind === 'save') p.save.setMode('save')
    else p.save.setMode(p.save.updateOverwrites ? 'overwrite' : 'update')
  }
  const ways: WaysOn = {
    reread: rereadOf(step, readFailed, p.read.behind, p.actions.late),
    read: p.read,
    onCheck: p.flag === 'unknown' ? p.onRetryFlag : p.stored.refresh,
    onSendAgain: p.sendAgain,
    onWithoutMessage: p.stored.goOn,
  }
  return { step, sheet, press, ways }
}
