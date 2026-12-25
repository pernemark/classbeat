import type { ClassSummary, Revision } from '../../api/classes'
import type { EditorBlock } from '../editor/blocks'
import type { BlockMarks } from '../editor/overlayMarks'
import type { PendingEdit } from '../editor/pendingEdit'
import type { Off, Press } from './partEdit_policy'

// The presses under the ride on their way to the server (#1661). One is sent at a time; those that come
// meanwhile wait, and anything but a stored edit throws them away: they were made on a class that is no
// longer what the page showed. Pure.

/** An undo names the version it was offered for: on any other one it does nothing. */
export type Act = Press | { kind: 'undo'; of: string }

export interface Sent {
  act: Act
  /** The version it was made on, with its blocks and locks. */
  before: Revision
  blocks: EditorBlock[]
  marks: BlockMarks[]
  /** `open`: on its way. `answered`: stored, and the class is being read again. `unknown`: no answer came. */
  how: 'open' | 'answered' | 'unknown'
  /** The version it makes; null until that is known. */
  id: string | null
  /** The class as read when the answer came, or did not: only a newer read says what became of it. */
  at: ClassSummary
}

export type Problem =
  /** `offer`: it can still be asked for in the chat. */
  | { kind: 'refused'; act: Act; why: string; offer: boolean }
  | { kind: 'off'; act: Press; off: Off }
  | { kind: 'stale'; act: Act; pending: PendingEdit | null; at: ClassSummary }

export interface PressState {
  queue: readonly Act[]
  sent: Sent | null
  problem: (Problem & { dropped: number }) | null
}

export type PressEvent =
  | { type: 'pressed'; act: Act }
  | { type: 'started'; sent: Sent }
  | { type: 'settled'; how: 'answered' | 'unknown'; id?: string; at: ClassSummary }
  /** The one that was sent was refused. */
  | { type: 'refused'; problem: Problem }
  /** The first that waits cannot be made, so it is not sent. */
  | { type: 'stopped'; problem: Problem }
  /** The first that waits means nothing any more (an undo of another version). */
  | { type: 'skipped' }

/** More than this is not a wish any more. */
export const QUEUE_MAX = 8

export const NO_PRESSES: PressState = { queue: [], sent: null, problem: null }

export function pressReducer(state: PressState, event: PressEvent): PressState {
  switch (event.type) {
    case 'pressed':
      return { ...state, problem: null, queue: state.queue.length < QUEUE_MAX ? [...state.queue, event.act] : state.queue }
    case 'started':
      return { queue: state.queue.slice(1), sent: event.sent, problem: null }
    case 'settled':
      if (state.sent === null) return state
      return {
        ...state,
        queue: event.how === 'unknown' ? [] : state.queue,
        sent: { ...state.sent, how: event.how, id: event.id ?? state.sent.id, at: event.at },
      }
    case 'refused':
      return { queue: [], sent: null, problem: { ...event.problem, dropped: state.queue.length } }
    case 'stopped':
      return { ...state, queue: [], problem: { ...event.problem, dropped: Math.max(state.queue.length - 1, 0) } }
    case 'skipped':
      return { ...state, queue: state.queue.slice(1) }
  }
}
