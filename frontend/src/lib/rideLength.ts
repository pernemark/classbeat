// Which of the durations in the words is the class's length, in minutes (`rideSpan` finds them). Pure.

import type { Clause } from './rideClause'
import { groupsIn, isRepeated } from './rideGroup'
import { kindOf } from './rideKnown'
import { WHEN, WISH } from './rideNeutral'
import { leadsOn } from './rideRetract'
import { MAX_LENGTH, spans, type Span } from './rideSpan'
import { numberAt, type Place } from './rideTokens'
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
  // "we want 45 min with 3 climbs", "actually 45 min with 3 climbs"
  const opens = list.slice(0, start).every((token) => WISH.has(token)) || leadsOn(list.slice(0, start))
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

/** Where a plain number of minutes stands; null for an hour, or minutes said in another way. */
function placeOf({ words, at }: Clause, { start, end }: Span): Place | null {
  const unit = words[start + 1] ?? ''
  return end === start + 2 && numberAt(words, start) !== null && (w.MINUTE_UNITS.has(unit) || unit === 'm') ? at[start]! : null
}

interface Length {
  minutes: number
  /** Every place that says it. */
  places: (Place | null)[]
}

/**
 * The class's length, within the backend's bounds, and where it stands: the one a sound clause ties to
 * the class, or the only length in the whole text when its clause is sound and names no part. Else null,
 * and the sketch assumes. Under `MIN_LENGTH` is a part's length, a range is no length, and a later clause
 * that says another length by itself ("actually 60 minutes") leaves none.
 */
export function readLength(clauses: Clause[]): Length | null {
  const tied = new Map<number, (Place | null)[]>()
  let count = 0
  let rival = false
  let lone: Length | null = null
  const forget = () => {
    tied.clear()
    rival = false
    lone = null
  }
  for (const clause of clauses) {
    const parts = hasParts(clause) // once: a clause may hold many lengths
    const groups = new Set(groupsIn(clause.words)) // "3 blokke af 20 minutter"
    const before = [...tied.keys()]
    if (clause.unnamed?.length) {
      count += 1
      forget()
    }
    for (const span of spans(clause.words)) {
      count += 1
      // a doubtful clause takes back what came before it; unknown words leave a short length unread
      if (!clause.sound || (!clause.plain && span.minutes < MIN_UNPLAIN)) forget()
      else if (span.minutes >= MIN_LENGTH && !groups.has(span.start) && !isPart(clause.words, span)) {
        const minutes = bounded(span.minutes)
        const place = placeOf(clause, span)
        if (!span.range && isTheClass(clause.words, span)) tied.set(minutes, [...(tied.get(minutes) ?? []), place])
        else if (!parts) {
          // "we start with 10 minutes easy" is a stretch of the class
          const stretch = clause.words.some((token) => w.NOT_THE_CLASS.has(token)) && before.every((said) => minutes < said)
          rival ||= !stretch && before.some((said) => span.range === true || said !== minutes)
          if (!span.range) lone = { minutes, places: [place] }
        }
      }
    }
  }
  const [only] = tied
  if (tied.size > 0) return tied.size === 1 && only && !rival ? { minutes: only[0], places: only[1] } : null
  return count === 1 && !clauses.some(isRival) ? lone : null
}
