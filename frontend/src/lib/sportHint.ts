// The start screen's Cycling/Running toggle follows the request while the instructor types (#1544,
// owner 2026-11-26: "This switch toggles [if] running is mentioned"). Pure: no React, no storage.
//
// - `sportHint(text)`: Running when the text names running (whole words, case aside, in en, sv and
//   da), does not refuse it ("not a run") and names no ride; Cycling otherwise, also when it names both ("a ride, then a run": the
//   reading refuses that politely, `two_sports`) or neither.
// - The toggle state is `{ sport, manual }`. While `manual` is false, `followText` sets the sport
//   from the hint on every change, so it flips back to Cycling when the running words are gone. A
//   choice by hand (`chooseSport`) sets `manual` and always wins: typing never moves it again.
// - `sportOverride(state)`: what the request sends as `sport_override`: only a choice by hand (#1558).
//   A flip by the words stays on the screen and is not sent ("a class we run on Tuesdays" names no
//   run), so the reading decides the sport, and the instructor confirms it. When a sent sport and
//   the words disagree the reading asks (backend `which_sport`).
// - `initialToggle(text, kept, manual)`: a kept request ("Try again") restores its sport; it counts as
//   chosen by hand when it was (`manual`, kept with the request) or differs from what the words say,
//   so the hint never undoes it and a hand-picked sport that matches the words is sent again.

import { readRide } from './rideRead'
import type { Sport } from './sportWords'

export { words, type Sport } from './sportWords'

export interface SportToggle {
  sport: Sport
  /** The instructor chose the sport by hand: the text no longer moves it. */
  manual: boolean
}

/** The sport the reader reads, so that the select and what is listed as read never disagree (#1662). */
export const sportHint = (text: string): Sport => readRide(text).sport

export const AUTO_CYCLING: SportToggle = { sport: 'cycling', manual: false }

/** The toggle after the text changed: the hint's sport unless the instructor chose by hand. */
export function followText(state: SportToggle, text: string): SportToggle {
  if (state.manual) return state
  const sport = sportHint(text)
  return sport === state.sport ? state : { sport, manual: false }
}

/** The toggle after the instructor chose a sport by hand: it sticks. */
export function chooseSport(sport: Sport): SportToggle {
  return { sport, manual: true }
}

/** The `sport_override` the request sends (see the module): a choice by hand only, else undefined. */
export function sportOverride(state: SportToggle): Sport | undefined {
  return state.manual ? state.sport : undefined
}

/** The first state: the words' hint, or a kept request's sport (by hand when it was, or the words differ). */
export function initialToggle(text: string, kept: Sport | null = null, manual = false): SportToggle {
  const hinted = sportHint(text)
  if (kept === null || (kept === hinted && !manual)) return { sport: hinted, manual: false }
  return chooseSport(kept)
}
