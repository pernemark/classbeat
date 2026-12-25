import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { getOverlay, isStale, postPartEdit, refusalReason, undoPartEdit, type EditOp } from '../../api/classEdits'
import type { ClassSummary, Revision } from '../../api/classes'
import { ApiError } from '../../api/client'
import { OutcomeUnknownError } from '../../api/deadline'
import type { DraftSegment } from '../../api/draftTypes'
import { errorMessage } from '../../api/messages'
import { decodeBlocks, type EditorBlock } from '../../lib/editor/blocks'
import { marksByBlock } from '../../lib/editor/overlayMarks'
import { pendingOf, stillApplies } from '../../lib/editor/pendingEdit'
import { editOf, expected, type Off, type Press } from '../../lib/ride/partEdit_policy'
import { refusalText } from '../../lib/ride/partWords'
import { NO_PRESSES, pressReducer, type Act, type Problem } from '../../lib/ride/pressQueue_model'
import { partMode, type PartMode } from '../../lib/ride/partMode_policy'
import type { RevisionState } from '../useClassData'
import { useRead, type Read } from '../useRead'
import { useWrite } from '../useWrite'

/** How long the ride as it was stays dotted behind the new one. */
export const GHOST_MS = 6000

export type PartOutcome =
  | (Exclude<Problem, { kind: 'stale' }> & { dropped: number })
  /** `again`: the page has the newest class, and the change still means the same there. */
  | { kind: 'stale'; act: Act; again: boolean; dropped: number }
  | { kind: 'done'; act: Act; before: readonly EditorBlock[]; after: readonly EditorBlock[] }
  /** No answer came: the class is being read, or it was and does not have the change. */
  | { kind: 'looking'; act: Act }
  | { kind: 'notThere'; act: Act }

export interface PartEdits {
  mode: PartMode
  /** The server's answer about direct edits could not be read. */
  unread: Pick<Read<unknown>, 'failure' | 'reading' | 'retry'> | null
  /** The class with every press that waits, for the values the controls show. */
  blocks: EditorBlock[]
  offOf: (press: Press) => Off | null
  press: (press: Press) => void
  undo: () => void
  /** Makes the press a stale answer stopped, on the newest class. */
  again: () => void
  look: () => void
  /** A press is on its way, or the class is being read after one. */
  waiting: boolean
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
 * each other, and each is worked out on the class the one before it made. Anything but a stored edit stops
 * the ones that wait. An edit whose answer is lost is looked for in the class: sent again it would be
 * refused as stale, so it is never made twice.
 */
export function usePartEdits(p: {
  summary: ClassSummary
  /** The current version once it is read, and whether the page shows it. */
  revision: Revision | null
  current: boolean
  beforeApproval: boolean
  /** The save of the class is being confirmed or is about to start. */
  saving: boolean
  reload: () => void
}): PartEdits {
  const { summary, revision, reload } = p
  const { id: classId, currentRevisionId: current } = summary
  const { send, busy: writing } = useWrite({ repeat: true, isUnknown })
  const [{ queue, sent, problem }, dispatch] = useReducer(pressReducer, NO_PRESSES)
  const [faded, setFaded] = useState<string | null>(null)
  const [last, setLast] = useState({ classId, revision })
  if ((revision !== null && revision !== last.revision) || last.classId !== classId) setLast({ classId, revision })

  const asks = p.current && current !== null && !p.beforeApproval && summary.sport !== 'running' && !summary.soundless && summary.openJob === null
  const read = useRead((signal) => getOverlay(classId, signal), `${classId}:${current ?? ''}`, asks)
  const overlay = read.data?.kind === 'ready' ? read.data.overlay : null
  const raw = useMemo(() => (revision === null ? null : decodeBlocks(revision.raw)), [revision])
  const fresh = asks && overlay !== null && raw !== null && revision !== null && overlay.revisionId === current && revision.id === current
  const blocks = useMemo(() => (fresh ? raw : []), [fresh, raw])
  const marks = useMemo(() => (fresh ? marksByBlock(blocks, overlay.records) : []), [fresh, blocks, overlay])

  const landed = sent !== null && sent.how !== 'open' && fresh && summary !== sent.at
  const ours = landed && (sent.id === null ? overlay.undo?.revisionId === sent.before.id : current === sent.id)
  const waiting = writing || queue.length > 0 || (sent !== null && !landed && sent.how === 'answered')

  // The class moved between two reads: the overlay is of a newer version than the page.
  const behind = overlay !== null && overlay.revisionId !== current
  useEffect(() => {
    if (behind) reload()
  }, [behind, reload])

  const newest = useRef(summary)
  useEffect(() => {
    newest.current = summary
  })

  const start = useCallback(
    (act: Act) => {
      if (revision === null || overlay === null) return
      let op: EditOp | null = null
      let undo = null
      if (act.kind === 'undo') {
        undo = act.of === revision.id ? overlay.undo : null
        if (undo === null) {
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
      const step = undo
      const edit = op
      dispatch({ type: 'started', sent: { act, before: revision, blocks, marks, how: 'open', id: step?.revisionId ?? null, at: summary } })
      const settle = (how: 'answered' | 'unknown', id?: string) => {
        dispatch({ type: 'settled', how, id, at: newest.current })
        reload()
      }
      void send<string | undefined>(
        async (listener) => {
          if (step !== null) await undoPartEdit(classId, step, revision.id, listener)
          else if (edit !== null) return (await postPartEdit(classId, revision.id, edit, listener)).revisionId
          return undefined
        },
        {
          done: (id) => {
            settle('answered', id)
          },
          unknown: () => {
            settle('unknown')
          },
          // It settled after the page went on: the class may be another one than it shows.
          stale: (settled) => {
            if (settled !== null) reload()
          },
          describe: (error) => {
            const reason = refusalReason(error)
            const pending = edit === null ? null : pendingOf(edit, blocks, [])
            const why = reason === null ? errorMessage(error) : refusalText(reason)
            dispatch({
              type: 'refused',
              problem: isStale(error) ? { kind: 'stale', act, pending, at: newest.current } : { kind: 'refused', act, why, offer: reason !== null && act.kind !== 'undo' },
            })
            if (reason !== null) reload()
            return null
          },
        },
      )
    },
    [blocks, classId, marks, overlay, reload, revision, send, summary],
  )

  // One at a time, and only on a class that is read whole: the version, its locks and its undo.
  const blocked = p.saving || summary.openJob !== null
  const ready = fresh && !blocked && !writing && (sent === null || landed)
  const next = queue[0]
  useEffect(() => {
    if (next === undefined) return
    // A save began: what waited is not made after it, when nobody looks for it any more.
    if (blocked) dispatch({ type: 'stopped', problem: { kind: 'refused', act: next, why: refusalText('class_busy'), offer: false } })
    else if (ready) start(next)
  }, [blocked, ready, next, start])

  const base = sent === null || landed || sent.how === 'unknown' ? { blocks, marks } : sent
  const presses = [...(sent !== null && !landed && sent.how !== 'unknown' ? [sent.act] : []), ...queue].filter((a): a is Press => a.kind !== 'undo')
  const shown = expected(base.blocks, base.marks, presses)

  const enqueue = (act: Act) => {
    dispatch({ type: 'pressed', act })
  }

  const key = ours && sent !== null ? `${sent.before.id}:${current ?? ''}` : null
  useEffect(() => {
    if (key === null) return
    const timer = window.setTimeout(() => {
      setFaded(key)
    }, GHOST_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [key])

  let outcome: PartOutcome | null = null
  if (problem !== null) {
    outcome =
      problem.kind === 'stale'
        ? { kind: 'stale', act: problem.act, dropped: problem.dropped, again: problem.pending !== null && fresh && summary !== problem.at && stillApplies(problem.pending, blocks, []) }
        : problem
  } else if (sent !== null && sent.how === 'unknown' && !ours) outcome = { kind: landed ? 'notThere' : 'looking', act: sent.act }
  else if (ours && sent !== null && !waiting) outcome = { kind: 'done', act: sent.act, before: sent.blocks, after: blocks }

  return {
    mode: partMode({
      current: p.current && current !== null,
      beforeApproval: p.beforeApproval,
      busy: summary.openJob !== null || p.saving,
      running: summary.sport === 'running',
      soundless: summary.soundless,
      edits:
        read.data?.kind === 'unavailable' ? { reason: read.data.reason }
        : read.data?.kind === 'none' || (overlay !== null && revision?.id === current && raw === null) ? { reason: 'unsupported' }
        : fresh || sent !== null ? 'ready' : 'unread',
    }),
    unread: asks && read.failure !== null ? read : null,
    blocks: shown,
    offOf: (press) => editOf(shown, base.marks, press).off,
    press: enqueue,
    undo: () => {
      if (current !== null) enqueue({ kind: 'undo', of: current })
    },
    again: () => {
      if (outcome?.kind === 'stale' && outcome.again) enqueue(outcome.act)
    },
    look: reload,
    waiting,
    outcome,
    ghost: ours && sent !== null && faded !== key ? sent.before.segments : null,
    showing: (state) => (state.status === 'loading' && p.current && last.revision !== null ? { status: 'ready', revision: last.revision } : state),
  }
}
