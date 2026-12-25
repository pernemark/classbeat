import type { ClassSummary, Revision } from '../../api/classes'
import type { EditorBlock } from '../editor/blocks'
import type { BlockMarks } from '../editor/overlayMarks'
import type { PendingEdit } from '../editor/pendingEdit'
import type { Off, Press } from './partEdit_policy'

// The presses under the ride on their way to the server (#1661). One is sent at a time; those that come
// meanwhile wait, and anything but a stored edit throws them away: they were made on a class that is no
// longer what the page showed. Pure.
//
// A press that was sent goes `open` → `answered`, `lost` or `stale` → a result, and only a read of the class
// after its answer (`read`) makes that last step: what the page says of it is what the class says.

/** An undo names the version it was offered for: on any other one it does nothing. */
export type Act = Press | { kind: 'undo'; of: string }

export interface Sent {
  act: Act
  /** The page's own id of the edit; the version it makes keeps it. */
  key: string
  /** The version it was made on, with its blocks and locks. */
  before: Revision
  blocks: EditorBlock[]
  marks: BlockMarks[]
  /** For the way back after a stale answer; null for an undo. */
  pending: PendingEdit | null
  /** The version an undo goes to, or the one the answer named; null while that is not known. */
  id: string | null
  /** `open`: on its way. `lost`: no answer came. `stale`: refused, for the class is at another version. */
  how: 'open' | 'answered' | 'lost' | 'stale'
  /** The class as read when that became known: only a newer read says what became of the press. */
  at: ClassSummary
  /** How many that waited were thrown away. */
  dropped: number
}

export type Result =
  | { kind: 'done'; act: Act; before: Revision; blocks: EditorBlock[]; id: string }
  /** The class is still at the version it was made on. */
  | { kind: 'notThere'; act: Act; dropped: number }
  /** The class is at a version that is neither its base nor its own. `made`: it was stored before that. */
  | { kind: 'other'; act: Act; made: boolean; dropped: number }
  | { kind: 'stale'; act: Act; pending: PendingEdit | null; dropped: number }
  /** `offer`: it can still be asked for in the chat. */
  | { kind: 'refused'; act: Act; why: string; offer: boolean; dropped: number }
  | { kind: 'off'; act: Press; off: Off; dropped: number }

export interface PressState {
  queue: readonly Act[]
  /** A press was not taken: as many as may wait do. */
  full: boolean
  sent: Sent | null
  result: Result | null
  /** A press that got no answer and is not in the class: made again on that version, it is the same edit. */
  retry: { act: Act; base: string; key: string } | null
  /** Reads in a row that did not agree on the class's version. */
  behind: number
}

export type PressEvent =
  | { type: 'pressed'; act: Act }
  | { type: 'started'; sent: Sent }
  /** An answer came, late or not, or it is known that none does: `sent` as it is now. */
  | { type: 'settled'; sent: Sent }
  | { type: 'refused'; act: Act; why: string; offer: boolean }
  /** The class was read whole after that: its version, and the id of the edit that made it. */
  | { type: 'read'; current: string; editId: string | null }
  /** The class can no longer be edited here; the page says why. */
  | { type: 'closed' }
  /** The first that waits cannot be made, so it is not sent. */
  | { type: 'stopped'; problem: { kind: 'refused'; act: Act; why: string; offer: boolean } | { kind: 'off'; act: Press; off: Off } }
  /** The first that waits means nothing any more (an undo of another version). */
  | { type: 'skipped' }
  /** The class could not be read after a press: those that wait are not made some time later. */
  | { type: 'unread' }
  | { type: 'behind' }
  | { type: 'agreed' }

/** More than this is not a wish any more. */
export const QUEUE_MAX = 8

export const NO_PRESSES: PressState = { queue: [], full: false, sent: null, result: null, retry: null, behind: 0 }

/** The id of a press: that of the same press on the same version, when that one was lost. */
export function keyOf(state: Pick<PressState, 'retry'>, act: Act, base: string, fresh: () => string): string {
  const { retry } = state
  return retry !== null && retry.base === base && JSON.stringify(retry.act) === JSON.stringify(act) ? retry.key : fresh()
}

/** What became of `sent`, from the version the class is at now. */
export function verdict(sent: Sent, current: string, editId: string | null): Result {
  const { act, dropped } = sent
  // An undo makes no version: the class at the one it goes to is what it asked for.
  const ours = act.kind === 'undo' ? current === sent.id : editId === sent.key || current === sent.id
  if (ours) return { kind: 'done', act, before: sent.before, blocks: sent.blocks, id: current }
  if (sent.how === 'stale') return { kind: 'stale', act, pending: sent.pending, dropped }
  if (sent.how === 'lost' && current === sent.before.id) return { kind: 'notThere', act, dropped }
  return { kind: 'other', act, made: sent.how === 'answered', dropped }
}

export function pressReducer(state: PressState, event: PressEvent): PressState {
  const waiting = state.queue.length
  switch (event.type) {
    case 'pressed':
      return waiting < QUEUE_MAX ? { ...state, result: null, full: false, queue: [...state.queue, event.act] } : { ...state, full: true }
    case 'started':
      return { queue: state.queue.slice(1), full: false, sent: event.sent, result: null, retry: null, behind: 0 }
    case 'settled': {
      const goesOn = event.sent.how === 'answered'
      return { ...state, queue: goesOn ? state.queue : [], full: goesOn && state.full, sent: { ...event.sent, dropped: goesOn ? 0 : waiting }, result: null, retry: null }
    }
    case 'refused':
      return { ...state, queue: [], full: false, sent: null, result: { kind: 'refused', act: event.act, why: event.why, offer: event.offer, dropped: waiting }, retry: null }
    case 'read': {
      const { sent } = state
      if (sent === null || sent.how === 'open') return state
      const result = verdict(sent, event.current, event.editId)
      const retry = result.kind === 'notThere' ? { act: sent.act, base: sent.before.id, key: sent.key } : null
      // On another version than the page showed, those that wait would mean something else.
      if (result.kind === 'other') return { ...state, queue: [], full: false, sent: null, result: { ...result, dropped: result.dropped + waiting }, retry }
      return { ...state, sent: null, result, retry }
    }
    case 'closed':
      return NO_PRESSES
    case 'stopped':
      return { ...state, queue: [], full: false, result: { ...event.problem, dropped: Math.max(waiting - 1, 0) } }
    case 'skipped':
      return { ...state, queue: state.queue.slice(1) }
    case 'unread':
      return { ...state, queue: [], full: false, sent: state.sent === null ? null : { ...state.sent, dropped: state.sent.dropped + waiting } }
    case 'behind':
      return { ...state, behind: state.behind + 1 }
    case 'agreed':
      return state.behind === 0 ? state : { ...state, behind: 0 }
  }
}
