import type { ComposerFlag } from '../../hooks/composer/useComposerFlag'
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
  | 'sending' // a message is on its way: from the press of Send the list is older than the last instruction
  | 'unsure' // a message got no answer, and no read since has worked: it may be stored
  | 'checkFailed' // the newest read of the stored messages failed, so a pending one is not ruled out
  | 'checking' // they have not been read yet, or not since the last message was stored
  | 'message' // one is pending and will be sent by itself: the user never approves something older than their last instruction
  | 'notFound' // a read since did not find that message, which is no proof: the user sends it again or goes on without it
  | 'swapping' // a swap of this list is on its way
  | 'replaced' // it was made, and the new list is not on the page yet
  | 'approving' // this list's approval is on its way
  | 'accepted' // it was accepted, and the page has not seen the class after it yet
  | 'rereading' // something may have changed the class and it has not been read since, or that read failed
  | 'running' // another job of the class is open
  | 'noProgram' // the saved workout has no program to update

/**
 * What the class waits for from the user before it can go on (ADR 0043 section 6): MOWL or Spotify, for the song
 * search or for the design, or, in a class begun without MOWL, the press that starts either.
 */
export type StepAsk =
  | 'mowl'
  | 'mowlForDesign'
  | 'mowlAgain' // the connection must be made again
  | 'spotify'
  | 'spotifyForDesign'
  | 'find'
  | 'design' // MOWL is there; whether Spotify is needed too is the server's to say
  | 'designReady' // Spotify was asked for, and is there now

export type ClassStep =
  | { kind: 'none' }
  | { kind: 'ask'; ask: StepAsk; wait: null }
  | { kind: 'approve'; wait: StepWait | null }
  | { kind: 'save' | 'update'; wait: StepWait | null }

export interface StepInput {
  chip: WorkspaceState
  currentOrigin: string | null
  /** The song list that waits is on the page: its ids are what an approval names. */
  listWaits: boolean
  /** The class has a waiting list that could not be read: the page cannot say what there is to save. */
  listUnread: boolean
  /** The composer for this user. With `uncovered` this class can still be finished: only changes wait, so a pending message does not hold it. */
  flag: Exclude<ComposerFlag, 'loading'>
  /** The stored messages, as `usePendingMessages` says: whether a message is on its way, */
  sending: boolean
  /** what is known of one that got no answer, */
  lost: 'unsure' | 'notFound' | null
  /** whether their newest read failed, */
  checkFailed: boolean
  /** and whether one is pending; null while that is not known. */
  messagePending: boolean | null
  /** The class or its list names the job to approve. */
  approvable: boolean
  /** What this page has asked of this very list (`useListActions`). */
  asked: 'swapping' | 'replaced' | 'approving' | 'accepted' | null
  /** Something may have changed the class since it was read (`useClassData`'s `behind`), or its newest read failed. */
  behind: boolean
  running: boolean
  /** What the class waits for from the user, or null. */
  ask?: StepAsk | null
  flow: Pick<SaveFlow, 'mode' | 'hasSaved' | 'showUpdate' | 'canWrite' | 'savedId'>
}

/** The class is a draft the user may save by hand: not a sketch, and not being saved by the driver (`save_pending`). */
export function savesByHand(chip: WorkspaceState, currentOrigin: string | null): boolean {
  return currentOrigin !== null && currentOrigin !== SKETCH && chip !== 'saving'
}

/** A pending message comes before the step. Not one that nobody can send now (#1683): it would hold the step for good. */
const messageFirst = (p: StepInput) => p.messagePending === true && p.flag !== 'uncovered'

function approveWait(p: StepInput): StepWait | null {
  if (p.flag === 'off') return 'paused'
  if (p.sending) return 'sending'
  if (p.lost === 'unsure' || (p.lost === 'notFound' && p.checkFailed)) return 'unsure'
  if (p.checkFailed || p.flag === 'unknown') return 'checkFailed'
  if (p.messagePending === null) return 'checking'
  if (messageFirst(p)) return 'message'
  if (p.lost !== null) return 'notFound'
  if (p.asked !== null) return p.asked
  if (p.behind) return 'rereading'
  return p.running || !p.approvable ? 'running' : null
}

export type Reread = 'failed' | 'offer' | null

/**
 * The step waits for the page to read the class again after a change: when that read `failed` the step
 * says so with a retry, and when it brought nothing new (or the change's own answer is late) it offers another. So the button never waits with no way on.
 */
export function rereadOf(step: ClassStep, readFailed: boolean, behind: boolean, late: boolean): Reread {
  if (step.kind !== 'approve') return null
  const asking = step.wait === 'approving' || step.wait === 'swapping'
  if (!asking && step.wait !== 'accepted' && step.wait !== 'replaced' && step.wait !== 'rereading') return null
  if (readFailed) return 'failed'
  return (asking ? late : !behind) ? 'offer' : null
}

/** The change itself went through and only the read after it did not: `ReadFailed` says so. */
export function wentThrough(step: ClassStep): boolean {
  return step.kind === 'approve' && (step.wait === 'accepted' || step.wait === 'replaced')
}

/** The step says already why no message can be sent, so the message box does not say it as well. */
export function saysBlocked(step: ClassStep): boolean {
  return step.kind === 'approve' && ['message', 'paused', 'checkFailed'].includes(step.wait ?? '')
}

export function classStep(p: StepInput): ClassStep {
  if (p.chip === 'ready' && p.listWaits) return { kind: 'approve', wait: approveWait(p) }
  if (p.ask != null && !p.listUnread) {
    // A message comes first: it is sent by itself and may change the sketch. So does a job that runs.
    const free = p.flag !== 'off' && p.flag !== 'unknown' && !p.running && !p.sending && p.messagePending !== null && !messageFirst(p)
    return free ? { kind: 'ask', ask: p.ask, wait: null } : { kind: 'none' }
  }
  // While a confirmation is open its own buttons are the step.
  if (p.listUnread || !savesByHand(p.chip, p.currentOrigin) || p.flow.mode !== null) return { kind: 'none' }
  const busy = p.flow.canWrite ? null : 'running'
  if (!p.flow.hasSaved) return { kind: 'save', wait: busy }
  if (p.flow.showUpdate) return { kind: 'update', wait: p.flow.savedId === null ? 'noProgram' : busy }
  return { kind: 'none' }
}
