import * as rideReader from '../../lib/rideReader'
import type { Sport } from '../../lib/sportWords'
import { useSketchWith } from './useSketchWith'

export type { Sketched } from './useSketchWith'

/** The start page's sketch: its reader is there from the start. */
export function useSketch(words: string, sport: Sport, maxMinutes: number | null) {
  return useSketchWith(rideReader, words, sport, maxMinutes)
}
