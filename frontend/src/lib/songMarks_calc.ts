// The songs that are ready while they are being found (ADR 0043 section 7, #1665). Pure: folds the
// job's `claimed`, `stage_started` and `song_timed` events and says what the page may show. An event
// carries a place in the list and the list's length, nothing else, so the page claims no more.
//
// Every rule goes by the event's `seq`, so the fold gives the same answer for events that are
// repeated or come out of order.

/** The longest list the page draws marks for; the server's own cap is far below it. */
const MAX_OF = 200

interface Timed {
  seq: number
  position: number
  of: number
}

export interface SongMarks {
  /** The `seq` of the newest `claimed` event: only marks after it count. */
  claim: number
  /** The `seq` of the newest `stage_started` event. */
  stage: number
  /** Every accepted `song_timed`, one for each `seq`. */
  timed: readonly Timed[]
}

export const NO_MARKS: SongMarks = { claim: 0, stage: 0, timed: [] }

const whole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)

export function foldMarks(marks: SongMarks, event: { seq: number; kind: string; payload: Record<string, unknown> }): SongMarks {
  const { seq, kind, payload } = event
  if (kind === 'claimed') return seq > marks.claim ? { ...marks, claim: seq } : marks
  if (kind === 'stage_started') return seq > marks.stage ? { ...marks, stage: seq } : marks
  if (kind !== 'song_timed') return marks
  const { position, of } = payload
  if (!whole(position) || !whole(of) || position < 1 || position > of || of > MAX_OF) return marks
  if (marks.timed.some((t) => t.seq === seq)) return marks
  return { ...marks, timed: [...marks.timed, { seq, position, of }] }
}

export interface ReadySongs {
  /** The places in the list (from 1) of the songs that are ready, in order, each once. */
  positions: readonly number[]
  /** The list's length, or null while no song of this claim is ready. */
  of: number | null
  /** The work started again and fewer songs are ready than the page has already shown. */
  restarted: boolean
  /** The length of the newest list there was a mark for, of an earlier claim too: the row keeps its height. */
  room: number | null
  /** Whether the line "n of m songs ready" is shown. */
  counted: boolean
}

const places = (timed: readonly Timed[]): number[] => [...new Set(timed.map((t) => t.position))].sort((a, b) => a - b)

export function readySongs(marks: SongMarks): ReadySongs {
  const current = marks.timed.filter((t) => t.seq > marks.claim)
  const newest = current.reduce<Timed | null>((a, b) => (a === null || b.seq > a.seq ? b : a), null)
  const of = newest?.of ?? null
  const room = of ?? marks.timed.reduce<Timed | null>((a, b) => (a === null || b.seq > a.seq ? b : a), null)?.of ?? null
  const positions = places(current).filter((p) => of !== null && p <= of)
  const before = places(marks.timed.filter((t) => t.seq < marks.claim)).length
  // A later stage with songs still missing: those stay without a timing, so the line ends with the
  // stage (a search for another song brings it back with the next song that is ready).
  const counted = newest !== null && of !== null && !(marks.stage > newest.seq && positions.length < of)
  return { positions, of, room, restarted: positions.length < before, counted }
}

/**
 * The slots a note falls into now, in order. A first drawing that already holds several songs is a
 * replay or the kept songs: those are simply full.
 */
export function landing(before: readonly number[], now: readonly number[]): number[] {
  if (before.length === 0 && now.length > 1) return []
  return now.filter((p) => !before.includes(p))
}

export const FALL_MS = 250

/** The note's short fall from the ride into its slot. */
export const FALL = [
  { translate: '0 -1.5rem', opacity: 0 },
  { opacity: 1, offset: 0.15 },
  { translate: '0 0', opacity: 1 },
]
