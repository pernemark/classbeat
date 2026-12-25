// Where in the words each thing that was read stands (#1662): a correction may change those characters
// and no others, and only the reader knows them. Pure.

import type { Place } from './rideTokens'
import type { Field } from './rideListed'

export interface Mention {
  /** All that was read: a number with its unit or its noun, or the one word. */
  at: Place
  /** The number in it, when a number says it. */
  number: Place | null
  /** Nothing stands between the number and the noun, so both can be written anew. */
  close: boolean
}

export type Mentions = Partial<Record<Field, Mention[]>>

export const word = (at: Place): Mention => ({ at, number: null, close: true })
