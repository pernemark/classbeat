import { createContext, type ReactNode, type RefObject } from 'react'
import type { DraftSegment } from '../../api/draftTypes'
import type { Ride } from '../../lib/ride/place_calc'

// Small on purpose: the chart of the public pages reads `RideSeekContext` and must not pull the
// rehearsal in with it.

export interface RideState {
  ride: Ride
  running: boolean
  at: number
  /** Where rehearsing started; null while it is not running. */
  from: number | null
  /** The user takes the place: rehearsing stops. */
  take: (at: number) => void
  toggle: () => void
  stop: () => void
  /** The light and the ride, to scroll to when a part's name is pressed. */
  stage: RefObject<HTMLDivElement | null>
}

export const RideStateContext = createContext<RideState | null>(null)

/** The part at the place, apart from the state so that the lists re-render only when it changes. */
export const RidePartContext = createContext<{ part: number; goTo: (part: number) => void } | null>(null)

/** The class before the last change, for the dotted line behind the ride; null most of the time. */
export const RideGhostContext = createContext<readonly DraftSegment[] | null>(null)

/** What a chart lays over its plot to move the place; null where there is no ride to drive. */
export const RideSeekContext = createContext<ReactNode>(null)

/**
 * Songs are being found: the light keeps their line free, so that the ride does not move when they come, and
 * hands the line over, for the count on a short screen. Null when none are.
 */
export const RideSongLineContext = createContext<((line: HTMLElement | null) => void) | null>(null)
