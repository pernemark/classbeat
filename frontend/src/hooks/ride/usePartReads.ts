import { useEffect, useMemo } from 'react'
import { getOverlay, type Overlay } from '../../api/classEdits'
import type { ClassSummary, Revision } from '../../api/classes'
import { decodeBlocks, type EditorBlock } from '../../lib/editor/blocks'
import { marksByBlock, type BlockMarks } from '../../lib/editor/overlayMarks'
import type { ReadFailure } from '../../lib/readState'
import type { RevisionState } from '../useClassData'
import { useRead } from '../useRead'

/** Reads that do not agree on the version are made again this many times, then the page asks the user. */
const MAX_BEHIND = 3

/** The current version read whole: what an edit is worked out on. */
export interface WholeClass {
  revision: Revision
  overlay: Overlay
  blocks: EditorBlock[]
  marks: BlockMarks[]
}

/**
 * Everything a press depends on: the class (the page's), its current version (the page's) and what the
 * server says of editing it. Each of the three ends, in an answer or in a `failure`; `look` reads again
 * whichever is missing.
 */
export function usePartReads(p: {
  summary: ClassSummary
  version: RevisionState
  /** The page's newest read of the class. */
  read: { failure: ReadFailure | null; reading: boolean }
  /** The class may be edited here at all: nothing is asked of the others. */
  asks: boolean
  reload: () => void
  behind: { count: number; add: () => void; clear: () => void }
}) {
  const { summary, version, asks, reload, behind } = p
  const current = summary.currentRevisionId
  const own = useRead((signal) => getOverlay(summary.id, signal), `${summary.id}:${current ?? ''}`, asks)
  const overlay = own.data?.kind === 'ready' ? own.data.overlay : null
  const revision = version.status === 'ready' && version.revision.id === current ? version.revision : null
  const blocks = useMemo(() => (revision === null ? null : decodeBlocks(revision.raw)), [revision])
  const whole = useMemo<WholeClass | null>(
    () => (asks && overlay !== null && blocks !== null && revision !== null && overlay.revisionId === revision.id ? { revision, overlay, blocks, marks: marksByBlock(blocks, overlay.records) } : null),
    [asks, blocks, overlay, revision],
  )

  // The class moved between two reads: read both again, as `loadEditor` does.
  const { count, add, clear } = behind
  const apart = asks && overlay !== null && overlay.revisionId !== current
  const { reload: readOwn } = own
  useEffect(() => {
    if (overlay === null || !apart || count >= MAX_BEHIND) return
    add()
    reload()
    void readOwn()
    // Once for each answer: `count` and the rest change because of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay, apart])
  const agreed = whole !== null
  useEffect(() => {
    if (agreed) clear()
  }, [agreed, clear])

  const failed = (read: { failure: ReadFailure | null; reading: boolean }) => (read.reading ? null : read.failure)
  const failure = !asks ? null : (failed(p.read) ?? (version.status === 'failed' ? failed(version) : null) ?? failed(own) ?? (apart && count >= MAX_BEHIND ? 'failed' : null))
  const reason = own.data?.kind === 'unavailable' ? own.data.reason : own.data?.kind === 'none' || (overlay !== null && revision !== null && blocks === null) ? 'unsupported' : null
  return {
    whole,
    /** The server's reason why this draft takes no edits, or null. */
    reason: asks ? reason : null,
    failure,
    /** A failed read is being made again. */
    reading: own.reading,
    look: () => {
      clear()
      reload()
      if (version.status === 'failed') version.retry()
      if (own.failure !== null) own.retry()
      else void readOwn()
    },
  }
}
