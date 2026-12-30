// The reader of the words and what follows from it, as one module (#1663). The start page, a chunk of its own,
// imports it; the front page loads it after its first paint (`landing/useReader.ts`), so that its word lists are
// in nobody's first load. Pure.

export { correctWords, editBetween } from './rideCorrect'
export { assumedList, drawnRide, readList } from './rideListed'
export { sketchRide } from './rideSketch'
export { sportHint } from './sportHint'

export type RideReader = typeof import('./rideReader')
