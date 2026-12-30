// How many of one part a sketch draws (#1662). Alone, so that naming the other values of a chip needs no
// word list (`start/readLabels.ts` is in the front page's first load, #1663). Pure.

import type { PartKind } from './rideWords'

export const MAX_COUNT: Record<PartKind, number> = { climbs: 10, sprints: 20, intervals: 20 }
