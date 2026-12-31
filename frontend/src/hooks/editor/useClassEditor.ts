import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { refusalReason, isStale, type EditOp } from '../../api/classEdits'
import { sendEdit, sendStep } from '../../api/classEditWrites'
import type { Listener } from '../../api/deadline'
import { pieceLabels } from '../../lib/editor/clips'
import { pendingOf, stillApplies, type PendingEdit } from '../../lib/editor/pendingEdit'
import { failureOf, type ReadFailure } from '../../lib/readState'
import { useWrite } from '../useWrite'
import { loadEditor, type EditorData, type EditorLoad } from './loadEditor'

/** `round` counts the reads: a state of round n is the answer to the n-th read. */
export type EditorState =
  | { status: 'loading' }
  | { status: 'failed'; failure: ReadFailure; reading: boolean }
  | ({ status: 'done'; round: number } & EditorLoad)

/** What the last edit, undo or redo left for the page to say. */
type Held =
  | null
  | { kind: 'stale'; pending: PendingEdit | null; afterRound: number }
  | { kind: 'refused'; reason: string }
  | { kind: 'failed' }
  /** No answer to a change made on draft `base`; `unread`: the class could not be read either. */
  | { kind: 'unknown'; pending: PendingEdit | null; base: string; afterRound: number; unread: boolean }

export type Outcome =
  | null
  /** The class moved under the page (another tab or a finished job): reloaded. `pending` is the unsent edit kept to apply again. */
  | { kind: 'stale'; pending: PendingEdit | null; applies: boolean }
  /** The server refused the edit by a reason code: nothing changed. */
  | { kind: 'refused'; reason: string }
  | { kind: 'failed' }
  /**
   * No answer: the class was read to find out. `not`: it is as it was, and the edit, when there is one, can be
   * applied again: both name the same draft (`api/classEditWrites.ts`). `moved`: it is another draft now, and only the
   * instructor can tell whose change that was, so the edit is not offered again.
   */
  | { kind: 'unknown'; seen: 'checking' | 'not' | 'moved' | 'unread'; pending: PendingEdit | null }

export interface ClassEditor {
  state: EditorState
  busy: boolean
  outcome: Outcome
  apply: (op: EditOp) => void
  undo: () => void
  redo: () => void
  /** Applies the edit kept across a stale 409, on the reloaded draft. */
  reapply: () => void
  dismiss: () => void
  reload: () => void
  /** Reads the class again after a change with no answer; a read that fails keeps what the page shows. */
  lookAgain: () => void
}

/**
 * The editor's state and its edits. Every edit sends the draft it was made on as `base_revision_id`
 * and every undo or redo the current draft as `expected_current_id`; on a 409 `stale_revision`
 * the page reloads, keeps the unsent edit and offers it again (only when it still means the same
 * block). The new content is never taken from an edit's answer: it is read again. With no answer the
 * page reads the class too, and works again at once: each change names its draft, so it is refused once another was made on it.
 */
export function useClassEditor(classId: string): ClassEditor {
  const [state, setState] = useState<EditorState>({ status: 'loading' })
  const [round, setRound] = useState(0)
  const roundRef = useRef(0)
  const { send, busy: inFlight } = useWrite({ repeat: true })
  const loadedRound = useRef(0) // the read the page's data came from
  const [held, setOutcome] = useState<Held>(null)
  const current = useRef<EditorData | null>(null)
  /** The read that finds out what became of a change: when it fails the page keeps what it shows, and what was typed. */
  const gentle = useRef(0)
  /** The changes with no answer, and the draft they were made on. */
  const doubt = useRef<{ base: string; whats: string[] } | null>(null)

  useEffect(() => {
    const abort = new AbortController()
    loadEditor(classId, abort.signal).then(
      (found) => {
        if (abort.signal.aborted) return
        current.current = found.kind === 'ready' ? found.data : null
        loadedRound.current = round
        setState({ status: 'done', round, ...found })
      },
      (error: unknown) => {
        if (abort.signal.aborted) return
        if (gentle.current !== round || current.current === null) {
          setState({ status: 'failed', failure: failureOf(error), reading: false })
          return
        }
        loadedRound.current = round
        setState((was) => (was.status === 'done' ? { ...was, round } : was))
        setOutcome((was) => (was?.kind === 'unknown' ? { ...was, unread: true } : was))
      },
    )
    return () => {
      abort.abort()
    }
  }, [classId, round])

  const reload = useCallback(() => {
    roundRef.current += 1
    setState((was) => (was.status === 'failed' ? { ...was, reading: true } : was))
    setRound(roundRef.current)
  }, [])

  const lookAgain = useCallback(() => {
    gentle.current = roundRef.current + 1
    setOutcome((was) => (was?.kind === 'unknown' ? { ...was, afterRound: gentle.current, unread: false } : was))
    reload()
  }, [reload])

  const run = useCallback(
    (work: (data: EditorData, listener: Listener) => Promise<void>, what: string, pending: PendingEdit | null) => {
      const data = current.current
      // Nothing is sent from a page that is still reading the draft its last edit made: it would be a stale edit.
      if (data === null || loadedRound.current < roundRef.current) return
      const base = data.revisionId
      /** The changes made on this draft before of which nobody knows whether they went through. */
      const open = () => (doubt.current?.base === base ? doubt.current.whats : [])
      const ask = () => {
        setOutcome({ kind: 'unknown', pending, base, afterRound: roundRef.current + 1, unread: false })
        lookAgain()
      }
      const unknown = () => {
        doubt.current = { base, whats: [...open(), what] }
        ask()
      }
      void send(
        (listener) => {
          setOutcome(null)
          return work(data, listener)
        },
        {
          done: () => {
            doubt.current = null
            setOutcome(null)
            reload()
          },
          unknown,
          describe: (error) => {
            const reason = refusalReason(error)
            if (isStale(error)) {
              // The same change sent before on this draft may be what moved the class: then it is not "not made".
              if (open().includes(what)) {
                ask()
                return null
              }
              setOutcome({ kind: 'stale', pending, afterRound: roundRef.current + 1 })
            } else if (reason !== null) setOutcome({ kind: 'refused', reason })
            else if (open().length > 0) ask() // this one was not made, but one before it may have been
            else setOutcome({ kind: 'failed' })
            // A refusal that says the draft can no longer be edited, and a stale answer, need the new truth.
            if (reason !== null && ['stale_revision', 'music_changed', 'mix_not_applied', 'class_busy', 'hash_mismatch'].includes(reason)) reload()
            return null
          },
        },
      )
    },
    [send, reload, lookAgain],
  )

  const edit = useCallback(
    (op: EditOp, pending: PendingEdit | null) => {
      run((d, listener) => sendEdit(classId, d.revisionId, op, listener), JSON.stringify(op), pending)
    },
    [classId, run],
  )

  const apply = useCallback(
    (op: EditOp) => {
      const data = current.current
      if (data !== null) edit(op, pendingOf(op, data.blocks, pieceLabels(data.timeline)))
    },
    [edit],
  )

  const step = useCallback(
    (which: 'undo' | 'redo') => {
      const picked = current.current?.overlay[which]
      if (picked === null || picked === undefined) return
      run((d, listener) => sendStep(classId, picked, d.revisionId, listener), picked.revisionId, null)
    },
    [classId, run],
  )
  const undo = useCallback(() => {
    step('undo')
  }, [step])
  const redo = useCallback(() => {
    step('redo')
  }, [step])

  // After the reload that follows a stale answer, the kept edit is checked against the new blocks.
  const outcome: Outcome = useMemo(() => {
    if (held?.kind === 'unknown') {
      const { pending } = held
      if (held.unread) return { kind: 'unknown', seen: 'unread', pending }
      if (state.status !== 'done' || state.round < held.afterRound) return { kind: 'unknown', seen: 'checking', pending }
      return { kind: 'unknown', seen: state.kind === 'ready' && state.data.revisionId === held.base ? 'not' : 'moved', pending }
    }
    if (held?.kind !== 'stale') return held
    const ready = state.status === 'done' && state.kind === 'ready' && state.round >= held.afterRound // the reload this answer asked for has come back
    const applies =
      held.pending !== null && ready && stillApplies(held.pending, state.data.blocks, pieceLabels(state.data.timeline))
    return { kind: 'stale', pending: held.pending, applies }
  }, [held, state])

  const reapply = useCallback(() => {
    if (outcome?.kind === 'unknown' && outcome.seen === 'not' && outcome.pending !== null) edit(outcome.pending.op, outcome.pending)
    else if (outcome?.kind === 'stale' && outcome.pending !== null && outcome.applies) edit(outcome.pending.op, null)
  }, [edit, outcome])

  const dismiss = useCallback(() => {
    setOutcome(null)
  }, [])

  // Busy while an edit is in flight and until the page has read the draft it made.
  const busy = inFlight || (state.status === 'done' && state.round < round)
  return { state, busy, outcome, apply, undo, redo, reapply, dismiss, reload, lookAgain }
}
