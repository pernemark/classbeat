import type { SaveFlow } from '../../components/classes/useSaveFlow'
import { SKETCH } from './workspaceKind'
import type { WorkspaceState } from './chip'

// The class's next step on the composer page (ADR 0043 section 3): the one primary button of the
// bottom bar (a phone) and of the title line (a wide screen), and why it cannot be pressed. Pure,
// and the only place this is decided: the bar, the title line, the approval sheet and the save area
// all read its answer. The rules are those of ADR 0038 sections 7 and 8.

/** Why the button cannot be pressed now. */
export type StepWait =
  | 'paused' // the operator turned the composer off
  | 'checkFailed' // the stored messages could not be read, so a pending one is not ruled out
  | 'checking' // they have not been read yet
  | 'message' // one is pending: the user never approves something older than their last instruction
  | 'replaced' // a swap replaced this list and the new one is not on the page yet
  | 'approving' // this list's approval is on its way
  | 'accepted' // it was accepted, and the page has not seen the class after it yet
  | 'running' // another job of the class is open
  | 'noProgram' // the saved workout has no program to update

export type ClassStep =
  | { kind: 'none' }
  | { kind: 'approve'; wait: StepWait | null }
  | { kind: 'save' | 'update'; wait: StepWait | null }

export interface StepInput {
  chip: WorkspaceState
  currentOrigin: string | null
  /** The song list that waits is on the page: its ids are what an approval names. */
  listWaits: boolean
  /** The class has a waiting list that could not be read: the page cannot say what there is to save. */
  listUnread: boolean
  paused: boolean
  /** `composer_flow` could not be read. */
  unchecked: boolean
  /** The stored messages: not read yet (null), or whether one is pending. */
  messagePending: boolean | null
  checkFailed: boolean
  /** The class or its list names the job to approve. */
  approvable: boolean
  replaced: boolean
  approving: boolean
  accepted: boolean
  running: boolean
  flow: Pick<SaveFlow, 'mode' | 'hasSaved' | 'showUpdate' | 'canWrite' | 'savedId'>
}

/** The class is a draft the user may save by hand: not a sketch, and not being saved by the driver (`save_pending`). */
export function savesByHand(chip: WorkspaceState, currentOrigin: string | null): boolean {
  return currentOrigin !== null && currentOrigin !== SKETCH && chip !== 'saving'
}

function approveWait(p: StepInput): StepWait | null {
  if (p.paused) return 'paused'
  if (p.messagePending === null) return p.checkFailed || p.unchecked ? 'checkFailed' : 'checking'
  if (p.messagePending) return 'message'
  if (p.replaced) return 'replaced'
  if (p.approving) return 'approving'
  if (p.accepted) return 'accepted'
  return p.running || !p.approvable ? 'running' : null
}

export type Reread = 'failed' | 'offer' | null

/**
 * The step waits for the page to read the class again after a change: when that read `failed` the step
 * says so with a retry, and when it brought nothing new (or the change's own answer is late, seen once
 * its sheet is closed) it offers another. So the button never waits with no way on.
 */
export function rereadOf(step: ClassStep, readFailed: boolean, readSince: boolean): Reread {
  if (step.kind !== 'approve') return null
  if (step.wait === 'approving') return 'offer'
  if (step.wait !== 'accepted' && step.wait !== 'replaced') return null
  return readFailed ? 'failed' : readSince ? 'offer' : null
}

/** The step says already why no message can be sent, so the message box does not say it as well. */
export function saysBlocked(step: ClassStep): boolean {
  return step.kind === 'approve' && (step.wait === 'message' || step.wait === 'paused' || step.wait === 'checkFailed')
}

export function classStep(p: StepInput): ClassStep {
  if (p.chip === 'ready' && p.listWaits) return { kind: 'approve', wait: approveWait(p) }
  // While a confirmation is open its own buttons are the step.
  if (p.listUnread || !savesByHand(p.chip, p.currentOrigin) || p.flow.mode !== null) return { kind: 'none' }
  const busy = p.flow.canWrite ? null : 'running'
  if (!p.flow.hasSaved) return { kind: 'save', wait: busy }
  if (p.flow.showUpdate) return { kind: 'update', wait: p.flow.savedId === null ? 'noProgram' : busy }
  return { kind: 'none' }
}
