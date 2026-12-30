import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import { flatten, type Bar } from '../profile'
import { segmentSeconds } from '../workout'

// The ride has one place (ADR 0043 section 4): an instant of the class, and what stands there. Pure.

export interface Ride {
  bars: Bar[]
  /** Where each part starts, in seconds. */
  partStarts: number[]
  partNames: string[]
  total: number
  /** In the order they start; empty while the class has no songs. */
  songs: Song[]
}

export interface Place {
  bar: Bar
  /** Which interval, counted through the whole class. */
  index: number
  part: number
  partName: string
  /** Seconds left of the interval. */
  left: number
  song: Song | null
}

export function rideOf(segments: DraftSegment[], songs: readonly Song[] | null): Ride {
  const partStarts: number[] = []
  let total = 0
  for (const segment of segments) {
    partStarts.push(total)
    total += segmentSeconds(segment)
  }
  return {
    bars: flatten(segments),
    partStarts,
    partNames: segments.map((s) => s.name),
    total,
    songs: [...(songs ?? [])].sort((a, b) => a.startSec - b.startSec),
  }
}

/** A place is inside the class: from its start to its last second. */
export function clampAt(total: number, at: number): number {
  return Math.min(Math.max(at, 0), Math.max(total - 1, 0))
}

/**
 * The place in the class after a change: the part under it stays under it, so that the next press is about
 * the same part. A class with other parts keeps only the time.
 */
export function keptPlace(before: Ride, after: Ride, at: number): number {
  const same = before.partNames.length === after.partNames.length && before.partNames.every((name, i) => name === after.partNames[i])
  const part = placeAt(before, at)?.part
  if (!same || part === undefined) return clampAt(after.total, at)
  const start = after.partStarts[part] ?? 0
  const end = after.partStarts[part + 1] ?? after.total
  return Math.min(Math.max(at, start), Math.max(end - 1, start))
}

const lastAtOrBefore = (starts: readonly number[], at: number): number => {
  let found = 0
  for (let i = 0; i < starts.length; i += 1) if ((starts[i] ?? 0) <= at) found = i
  return found
}

export function placeAt(ride: Ride, at: number): Place | null {
  const index = lastAtOrBefore(ride.bars.map((b) => b.start), at)
  const bar = ride.bars[index]
  if (bar === undefined) return null
  // The part of the interval that stands there: a part with no interval is never the place.
  const part = lastAtOrBefore(ride.partStarts, bar.start)
  return {
    bar,
    index,
    part,
    partName: ride.partNames[part] ?? '',
    left: Math.max(Math.ceil(bar.start + bar.sec - at), 0),
    // A song starts where the list says; before the first one there is none.
    song: ride.songs.findLast((s) => s.startSec <= at) ?? null,
  }
}

/** The tempo of the song at the place, when it is known. */
export function knownBpm(place: Pick<Place, 'song'> | null): number | null {
  const bpm = place?.song?.bpm ?? 0
  return bpm > 0 ? bpm : null
}

/** Where a key takes the place: interval by interval, part by part, to the ends; null for any other key. */
export function keyTarget(ride: Ride, at: number, key: string): number | null {
  const place = placeAt(ride, at)
  if (place === null) return null
  const interval = (i: number) => ride.bars[Math.min(Math.max(i, 0), ride.bars.length - 1)]?.start ?? 0
  // By start, not by number: a part with no interval starts where the next one does.
  const here = ride.partStarts[place.part] ?? 0
  if (key === 'ArrowRight' || key === 'ArrowUp') return interval(place.index + 1)
  if (key === 'ArrowLeft' || key === 'ArrowDown') return interval(place.index - 1)
  if (key === 'PageUp') return ride.partStarts.find((start) => start > here && start < ride.total) ?? here
  if (key === 'PageDown') return ride.partStarts.findLast((start) => start < here) ?? 0
  if (key === 'Home') return 0
  if (key === 'End') return interval(ride.bars.length - 1)
  return null
}
