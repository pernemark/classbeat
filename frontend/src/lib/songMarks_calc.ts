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
  /** Whether the line "n of m songs ready" is shown. */
  counted: boolean
}

const places = (timed: readonly Timed[]): number[] => [...new Set(timed.map((t) => t.position))].sort((a, b) => a - b)

export function readySongs(marks: SongMarks): ReadySongs {
  const current = marks.timed.filter((t) => t.seq > marks.claim)
  const newest = current.reduce<Timed | null>((a, b) => (a === null || b.seq > a.seq ? b : a), null)
  const of = newest?.of ?? null
  const positions = places(current).filter((p) => of !== null && p <= of)
  const before = places(marks.timed.filter((t) => t.seq < marks.claim)).length
  // A later stage with songs still missing: those stay without a timing, so the line ends with the
  // stage (a search for another song brings it back with the next song that is ready).
  const counted = newest !== null && of !== null && !(marks.stage > newest.seq && positions.length < of)
  return { positions, of, restarted: positions.length < before, counted }
}

/**
 * Where the mark of a place stands, in percent of the ride's width. Until the list is stored the page
 * does not know which part a song belongs to, so the places are spread evenly.
 */
export function markPlace(position: number, of: number): number {
  return ((position - 0.5) / of) * 100
}

/** More new marks than this at once are a replay or the kept songs: they are simply there. */
const MOST_FLIGHTS = 2

/** The marks that fly in: the few that are new since the last drawing. */
export function landing(before: readonly number[], now: readonly number[]): number[] {
  const added = now.filter((p) => !before.includes(p))
  return added.length <= MOST_FLIGHTS ? added : []
}

const STEPS = 14

/** A mark's short arc from below and to the left of its place, as keyframes of `translate`. */
export function flight(): { translate: string }[] {
  return Array.from({ length: STEPS }, (_, i) => {
    const k = i / (STEPS - 1)
    const y = 40 * (1 - k) - 48 * 4 * k * (1 - k)
    return { translate: `${String(Math.round(-36 * (1 - k)))}px ${String(Math.round(y))}px` }
  })
}

export const FLIGHT_MS = 450
