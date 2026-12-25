import type { DraftSegment } from '../../api/draftTypes'

// A part of the ride as its controls see it (ADR 0043 section 4): several blocks with one name. Pure.

/** What the controls read of a block; an `EditorBlock` is one. */
export interface PartBlock {
  /** Counted through the whole class: what an edit names. */
  index: number
  /** Which part. */
  segment: number
  sec: number
  zone: number
  standing: boolean
  ftpTest: boolean
}

export interface PartView {
  sec: number
  /** The hardest zone. */
  top: number
  /** Somewhere in the part the rider stands. */
  standing: boolean
}

export function viewOf(blocks: readonly PartBlock[], part: number): PartView | null {
  const own = blocks.filter((b) => b.segment === part)
  if (own.length === 0) return null
  return {
    sec: own.reduce((sum, b) => sum + b.sec, 0),
    top: Math.max(...own.map((b) => b.zone)),
    standing: own.some((b) => b.standing),
  }
}

/** The same parts with the same blocks, whichever version they are of (a swapped song changes none). */
export function shapeKey(segments: readonly DraftSegment[]): string {
  return JSON.stringify(segments.map((s) => [s.name, ...s.intervals.map((i) => [i.sec, i.zone, i.standing])]))
}

/** The blocks of a class that is only described, never edited: before an approval. */
export function blocksOf(segments: readonly DraftSegment[]): PartBlock[] {
  return segments
    .flatMap((s, segment) => s.intervals.map((i) => ({ segment, sec: i.sec, zone: i.zone, standing: i.standing, ftpTest: false })))
    .map((b, index) => ({ ...b, index }))
}
