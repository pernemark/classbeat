// Which of the durations in the words is the class's length, in minutes (`rideSpan` finds them). Pure.

import type { Clause } from './rideClause'
import { groupsIn, isRepeated } from './rideGroup'
import { kindOf } from './rideKnown'
import { WHEN, WISH } from './rideNeutral'
import type { Mention } from './ridePlaces'
import { MAX_LENGTH, spans, type Span } from './rideSpan'
import { numberAt } from './rideTokens'
import * as w from './rideWords'

/** The backend's shortest class (`Brief.length_min`); the longest is `MAX_LENGTH`. */
export const MIN_LENGTH = 10
/** Beside unknown words a shorter time is more likely something else ("stretch for 10 minutes"). */
const MIN_UNPLAIN = 20

/** The token `n` places before or after a span, not reaching across a break. */
function near(list: string[], from: number, step: 1 | -1, reach: number): string[] {
  const out: string[] = []
  for (let n = 0; n < reach; n += 1) {
    const token = list[from + step * n]
    if (token === undefined) break
    out.push(token)
  }
  return out
}

/** A warm-up, an interval or a slice of the class, not the class. */
function isPart(list: string[], { start, end }: Span): boolean {
  const before = near(list, start - 1, -1, 3)
  const [first = '', second = ''] = before
  if (first === 'x') return true
  if (w.OF.has(first) && kindOf(second) !== null) return true
  if (isRepeated(list, end)) return true // "20 min x 3"
  const after = near(list, end, 1, 2)
  return isOneOfThem(first, after) || [...before, ...after].some((token) => w.PART_OF_CLASS.has(token))
}

/** "a 15 minute climb", "three 20 minute flurbs": the length of parts. "20 min sprints" is not. */
function isOneOfThem(before: string, [noun = '', next = '']: string[]): boolean {
  if ([noun, next].some((token) => w.CLASS_WORDS.has(token))) return false
  if (w.ARTICLES.has(before)) return w.SINGULAR_PARTS.has(noun)
  return (numberAt([before], 0) ?? 0) >= 2 && noun !== ''
}

const isCompound = (token: string) => Object.values(w.PART_PREFIXES).some((starts) => starts.some((start) => token.startsWith(start)))

/**
 * The clause ties the length to the class: "a 45 minute ride", "make it 45 minutes", "ett pass på
 * 45 minuter", "20 min sprintpass"; or, from 20 minutes on, it opens the clause (wish words aside) and goes on "with"
 * or names the parts ("30 minute intervals", "20 min sprints").
 */
function isTheClass(list: string[], { start, end, minutes }: Span): boolean {
  const [first = '', second = ''] = near(list, start - 1, -1, 2)
  if ((w.IT.has(first) && w.MAKE.has(second)) || (w.OF.has(first) && w.CLASS_WORDS.has(second))) return true
  if (near(list, end, 1, 2).some((token) => w.CLASS_WORDS.has(token) || isCompound(token))) return true
  const opens = list.slice(0, start).every((token) => WISH.has(token)) // "we want 45 min with 3 climbs"
  // "45 minutes today with three climbs"
  const next = list.slice(end).find((token) => token !== 'i' && !WHEN.has(token)) ?? ''
  return opens && minutes >= 20 && (next === 'with' || next === 'med' || (kindOf(next) !== null && !w.SINGULAR_PARTS.has(next)))
}

/** A part word that is not refused, or a block word: a lone length beside it may be a part's. */
const hasParts = ({ words, refused }: Clause) =>
  words.some((token, i) => (kindOf(token) !== null && !refused.has(i)) || w.BLOCKS.has(token) || w.PART_OF_CLASS.has(token))

const TODAY = new Set(['today', 'tonight', 'now', 'idag', 'ikväll', 'nu', 'dag', 'i'])

/** "but today 45": a number on its own, which the length would be chosen over. */
function isRival({ words }: Clause): boolean {
  const rest = words.filter((token) => !TODAY.has(token))
  const only = rest.length === 1 && rest.length < words.length ? numberAt(rest, 0) : null
  return only !== null && only >= MIN_LENGTH && only <= MAX_LENGTH
}

const bounded = (minutes: number) => Math.min(Math.round(minutes), MAX_LENGTH)

/** Where a length stands. */
function mention({ words, at }: Clause, { start, end }: Span): Mention {
  return { at: [at[start]![0], at[end - 1]![1]], number: numberAt(words, start) === null ? null : at[start]!, close: true }
}

/**
 * The class's length, within the backend's bounds, and where it stands: the one a sound clause ties to
 * the class, or the only length in the whole text when its clause is sound and names no part. Else null,
 * and the sketch assumes. Under `MIN_LENGTH` is a part's length, and a range is no length.
 */
export function readLength(clauses: Clause[]): { minutes: number; mentions: Mention[] } | null {
  const tied = new Map<number, Mention[]>()
  let count = 0
  let lone: { minutes: number; mentions: Mention[] } | null = null
  for (const clause of clauses) {
    const parts = hasParts(clause) // once: a clause may hold many lengths
    const groups = new Set(groupsIn(clause.words)) // "3 blokke af 20 minutter"
    for (const span of spans(clause.words)) {
      count += 1
      // a doubtful clause takes back what came before it; unknown words leave a short length unread
      if (!clause.sound || (!clause.plain && span.minutes < MIN_UNPLAIN)) {
        tied.clear()
        lone = null
      } else if (!span.range && span.minutes >= MIN_LENGTH && !groups.has(span.start) && !isPart(clause.words, span)) {
        const minutes = bounded(span.minutes)
        if (isTheClass(clause.words, span)) tied.set(minutes, [...(tied.get(minutes) ?? []), mention(clause, span)])
        else if (!parts) lone = { minutes, mentions: [mention(clause, span)] }
      }
    }
  }
  const [only] = tied
  if (tied.size > 0) return tied.size === 1 && only ? { minutes: only[0], mentions: only[1] } : null
  return count === 1 && !clauses.some(isRival) ? lone : null
}
