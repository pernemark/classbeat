// Where in the words the numbers that were read stand (#1662): a correction may write another number in
// the place of one, and change no other character. Only the reader knows those places. Pure.

import type { Place } from './rideTokens'
import type { PartKind } from './rideWords'

/** Every place that says the field: the number's own characters, or null where no plain number says it. */
export type Mentions = Partial<Record<'length' | PartKind, (Place | null)[]>>
