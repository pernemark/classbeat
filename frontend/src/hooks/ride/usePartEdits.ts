import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { isStale, postPartEdit, refusalReason, undoPartEdit, type EditOp } from '../../api/classEdits'
import type { ClassSummary } from '../../api/classes'
import { ApiError } from '../../api/client'
import { OutcomeUnknownError } from '../../api/deadline'
import type { DraftSegment } from '../../api/draftTypes'
import { errorMessage } from '../../api/messages'
import type { EditorBlock } from '../../lib/editor/blocks'
import { pendingOf, stillApplies } from '../../lib/editor/pendingEdit'
import type { ReadFailure } from '../../lib/readState'
import { editOf, expected, type Off, type Press } from '../../lib/ride/partEdit_policy'
import { refusalText } from '../../lib/ride/partWords'
import { NO_PRESSES, keyOf, pressReducer, type Act, type Result, type Sent } from '../../lib/ride/pressQueue_model'
import { partMode, type PartMode } from '../../lib/ride/partMode_policy'
import type { RevisionState } from '../useClassData'
import { useWrite } from '../useWrite'
import { usePartReads } from './usePartReads'

/** How long the ride as it was stays dotted behind the new one. */
export const GHOST_MS = 6000

export type PartOutcome =
  | Exclude<Result, { kind: 'stale' | 'done' }>
  | { kind: 'done'; act: Act; before: readonly EditorBlock[]; after: readonly EditorBlock[] }
  /** `again`: the change still means the same on the newest class. */
  | { kind: 'stale'; act: Act; again: boolean; dropped: number }
  /** No answer came: the class is being read. */
  | { kind: 'looking'; act: Act; dropped: number }
  /** The class could not be read after the press. */
  | { kind: 'unread'; act: Act; how: 'answered' | 'lost' | 'stale'; dropped: number }

export interface PartEdits {
  mode: PartMode
  /** The server's answer about direct edits could not be read, and no press waits for it. */
  unread: { failure: ReadFailure; reading: boolean; retry: () => void } | null
  /** The class with every press that waits, for the values the controls show. */
  blocks: EditorBlock[]
  offOf: (press: Press) => Off | null
  press: (press: Press) => void
  undo: () => void
  /** Makes the press a stale answer stopped, on the newest class. */
  again: () => void
  /** Reads again whatever is missing. */
  look: () => void
  /** A press is on its way, or the class is being read after one. */
  waiting: boolean
  /** The last press was not taken: too many wait. */
  full: boolean
  outcome: PartOutcome | null
  ghost: DraftSegment[] | null
  /** The version to show: the one before until a new current one is read, so that the ride and its place stay. */
  showing: (state: RevisionState) => RevisionState
}

/** Any 5xx, a `busy` too: an undo reads the class again after its commit, so only the class itself can tell. */
const isUnknown = (error: unknown) => error instanceof OutcomeUnknownError || (error instanceof ApiError && error.status >= 500)

/**
 * The direct edits of the part at the place (ADR 0042 sections 3 and 4, #1661). Each press is one edit on
 * the version the page has read, sent with that version as its base; presses in quick succession wait for
 * each other, and each is worked out on the class the one before it made. What the page says of a press is
 * read from the class afterwards: a version is the press's own only when it carries the press's id.
 */
export function usePartEdits(p: {
  summary: ClassSummary
  /** The version the page shows, and whether it is the current one. */
  version: RevisionState
  current: boolean
  /** The page's newest read of the class. */
  read: { failure: ReadFailure | null; reading: boolean }
  beforeApproval: boolean
  /** The save of the class is being confirmed or is about to start. */
  saving: boolean
  reload: () => void
}): PartEdits {
  const { summary, reload } = p
  const { id: classId, currentRevisionId: current } = summary
  const { send, busy: writing } = useWrite({ repeat: true, isUnknown })
  const [state, dispatch] = useReducer(pressReducer, NO_PRESSES)
  const { queue, sent, result, retry } = state
  const revision = p.version.status === 'ready' && p.current ? p.version.revision : null
  const [last, setLast] = useState({ classId, revision })
  if ((revision !== null && revision !== last.revision) || last.classId !== classId) setLast({ classId, revision })

  const asks = p.current && current !== null && !p.beforeApproval && summary.sport !== 'running' && !summary.soundless && summary.openJob === null
  const add = useCallback(() => {
    dispatch({ type: 'behind' })
  }, [])
  const clear = useCallback(() => {
    dispatch({ type: 'agreed' })
  }, [])
  const reads = usePartReads({ summary, version: p.version, read: p.read, asks, reload, behind: { count: state.behind, add, clear } })
  const { whole, failure } = reads

  const newest = useRef(summary)
  useEffect(() => {
    newest.current = summary
  })

  const start = useCallback(
    (act: Act) => {
      if (whole === null) return
      const { revision: before, overlay, blocks, marks } = whole
      let op: EditOp | null = null
      const step = act.kind === 'undo' && act.of === before.id ? overlay.undo : null
      if (act.kind === 'undo') {
        if (step === null) {
          dispatch({ type: 'skipped' })
          return
        }
      } else {
        const made = editOf(blocks, marks, act)
        if (made.op === null) {
          dispatch({ type: 'stopped', problem: { kind: 'off', act, off: made.off } })
          return
        }
        op = made.op
      }
      const edit = op
      const mine: Sent = {
        act,
        key: keyOf({ retry }, act, before.id, () => crypto.randomUUID()),
        before,
        blocks,
        marks,
        pending: edit === null ? null : pendingOf(edit, blocks, []),
        id: step?.revisionId ?? null,
        how: 'open',
        at: summary,
        dropped: 0,
      }
      dispatch({ type: 'started', sent: mine })
      const settle = (how: 'answered' | 'lost' | 'stale', id = mine.id) => {
        dispatch({ type: 'settled', sent: { ...mine, how, id, at: newest.current } })
        reload()
      }
      void send<string | undefined>(
        async (listener) => {
          if (step !== null) await undoPartEdit(classId, step, before.id, listener)
          else if (edit !== null) return (await postPartEdit(classId, before.id, edit, mine.key, listener)).revisionId
          return undefined
        },
        {
          done: (id) => {
            settle('answered', id)
          },
          unknown: () => {
            settle('lost')
          },
          // It settled after the page went on: the class may be another one than it shows.
          stale: (settled) => {
            if (settled !== null) reload()
          },
          describe: (error) => {
            if (isStale(error)) {
              settle('stale')
              return null
            }
            const reason = refusalReason(error)
            dispatch({ type: 'refused', act, why: reason === null ? errorMessage(error) : refusalText(reason), offer: reason !== null && act.kind !== 'undo' })
            if (reason !== null) reload()
            return null
          },
        },
      )
    },
    [classId, reload, retry, send, summary, whole],
  )

  // What became of the press that was sent: only the class read after its answer says so.
  const known = sent !== null && sent.how !== 'open' && summary !== sent.at
  // While a job is open nothing is asked about edits, and the version alone tells.
  const read = asks ? (whole?.revision ?? null) : revision?.id === current ? revision : null
  const readId = known && read !== null ? read.id : null
  const readEdit = read?.editId ?? null
  const closed = known && reads.reason !== null
  useEffect(() => {
    if (closed) dispatch({ type: 'closed' })
    else if (readId !== null) dispatch({ type: 'read', current: readId, editId: readEdit })
  }, [closed, readId, readEdit])

  // One at a time, and only on a class that is read whole: the version, its locks and its undo.
  const blocked = p.saving || summary.openJob !== null
  const settled = sent !== null && sent.how !== 'open'
  const unread = settled && failure !== null
  const ready = whole !== null && !blocked && !writing && sent === null
  const next = queue[0]
  useEffect(() => {
    if (next === undefined) return
    // A save began: what waited is not made after it, when nobody looks for it any more.
    if (blocked) dispatch({ type: 'stopped', problem: { kind: 'refused', act: next, why: refusalText('class_busy'), offer: false } })
    else if (unread) dispatch({ type: 'unread' })
    else if (ready) start(next)
  }, [blocked, unread, ready, next, start])

  const presses = [...(sent !== null && (sent.how === 'open' || sent.how === 'answered') ? [sent.act] : []), ...queue].filter((a): a is Press => a.kind !== 'undo')
  const base = sent ?? whole
  const shown = expected(base?.blocks ?? [], base?.marks ?? [], presses)
  const waiting = !unread && (writing || queue.length > 0 || (settled && sent.how !== 'lost'))

  const enqueue = (act: Act) => {
    dispatch({ type: 'pressed', act })
  }

  const done = result?.kind === 'done' && whole?.revision.id === result.id ? result : null
  const [ghost, setGhost] = useState<{ id: string; segments: DraftSegment[]; over: boolean } | null>(null)
  if (done !== null && ghost?.id !== done.id + done.before.id) setGhost({ id: done.id + done.before.id, segments: done.before.segments, over: false })
  const ghostId = ghost?.id ?? null
  useEffect(() => {
    if (ghostId === null) return
    const timer = window.setTimeout(() => {
      setGhost((now) => (now?.id === ghostId ? { ...now, over: true } : now))
    }, GHOST_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [ghostId])

  const outcome = useMemo<PartOutcome | null>(() => {
    if (sent !== null && sent.how !== 'open' && unread) return { kind: 'unread', act: sent.act, how: sent.how, dropped: sent.dropped }
    if (sent?.how === 'lost') return { kind: 'looking', act: sent.act, dropped: sent.dropped }
    if (waiting || result === null) return null
    if (result.kind === 'done') return done === null || whole === null ? null : { kind: 'done', act: done.act, before: done.blocks, after: whole.blocks }
    if (result.kind === 'stale') return { kind: 'stale', act: result.act, dropped: result.dropped, again: result.pending !== null && whole !== null && stillApplies(result.pending, whole.blocks, []) }
    return result
  }, [done, result, sent, unread, waiting, whole])

  return {
    mode: partMode({
      current: p.current && current !== null,
      beforeApproval: p.beforeApproval,
      busy: blocked,
      running: summary.sport === 'running',
      soundless: summary.soundless,
      edits: reads.reason !== null ? { reason: reads.reason } : unread ? 'failed' : whole !== null || sent !== null ? 'ready' : 'unread',
    }),
    unread: sent === null && whole === null && failure !== null ? { failure, reading: reads.reading, retry: reads.look } : null,
    blocks: shown,
    offOf: (press) => editOf(shown, base?.marks ?? [], press).off,
    press: enqueue,
    undo: () => {
      if (current !== null) enqueue({ kind: 'undo', of: current })
    },
    again: () => {
      if (outcome?.kind === 'stale' && outcome.again) enqueue(outcome.act)
    },
    look: reads.look,
    waiting,
    full: state.full,
    outcome,
    ghost: ghost === null || ghost.over ? null : ghost.segments,
    showing: (now) => {
      // One that cannot be read after a press is said with the press (`unread`), and the ride stays.
      const awaited = now.status === 'loading' || (now.status === 'failed' && sent !== null)
      return awaited && p.current && last.revision !== null ? { status: 'ready', revision: last.revision } : now
    },
  }
}
