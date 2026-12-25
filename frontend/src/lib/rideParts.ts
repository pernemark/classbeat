// The climbs, sprints and intervals the clauses name, and what they refuse. Pure.

import type { Clause, Topic } from './rideClause'
import { counter } from './rideCount'
import { countsUnnamed } from './rideGroup'
import { kindOf, PART_KINDS } from './rideKnown'
import { word, type Mention, type Mentions } from './ridePlaces'
import type { Count } from './rideRead'
import * as w from './rideWords'

export const MAX_COUNT: Record<w.PartKind, number> = { climbs: 10, sprints: 20, intervals: 20 }

/** "sprint finish", "spurt på slutet", "sprint at the end". */
const atTheEnd = (list: string[], i: number) => list.slice(i + 1, i + 4).some((token) => w.END_WORDS.has(token))

interface Said {
  /** Every number said for it. */
  counts: number[]
  /** Counted, but not by one number: a group, or a second number without a name. */
  vague: boolean
  wanted: boolean
  refused: boolean
  /** Where it was said. */
  mentions: Mention[]
}

/** What one clause says of the parts, and what it leaves unread. */
function sayClause({ words, at: places, sound, plain, refused, unsure }: Clause): Map<Topic, Said | null> {
  const out = new Map<Topic, Said | null>()
  const at = (topic: Topic): Said => {
    const said = out.get(topic) ?? { counts: [], vague: false, wanted: false, refused: false, mentions: [] }
    out.set(topic, said)
    return said
  }
  const repeats = words.some((token) => w.BLOCKS.has(token))
  const countOf = counter(words)
  words.forEach((token, i) => {
    const finish = w.FINISH_WORDS.has(token)
    const kind = finish ? null : kindOf(token)
    const topic: Topic | null = finish ? 'finish' : kind
    if (topic === null) return
    const found = kind === null ? null : countOf(i)
    const counted = repeats && found?.n !== 'some' ? null : found
    // only a number says enough in a clause with unknown words
    if (!sound || unsure.has(i) || (!plain && !(counted?.numbered && !refused.has(i)))) {
      out.set(topic, null)
      return
    }
    // a number and its part, in the order they stand
    const by = counted?.by
    const mention: Mention =
      by === undefined
        ? word(places[i]!)
        : {
            at: [places[Math.min(by, i)]![0], places[Math.max(by, i)]![1]],
            number: places[by]!,
            close: Math.abs(i - by) === 1,
          }
    at(topic).mentions.push(mention)
    if (refused.has(i)) {
      at(topic).refused = true
      return
    }
    const count = counted?.n ?? null
    if (count === 0) at(topic).refused = true
    else if (kind === 'sprints' && atTheEnd(words, i) && (count === null || count === 1)) {
      at(topic).mentions.pop()
      at('finish').wanted = true
      at('finish').mentions.push(mention)
    } else {
      const said = at(topic)
      said.wanted = true
      if (count === 'some') said.vague = true
      else if (count !== null && kind !== null) said.counts.push(Math.min(Math.max(Math.round(count), 1), MAX_COUNT[kind]))
    }
  })
  return out
}

/** Two clauses of a topic together. A doubtful one (null) is forgotten by a later plain one. */
function both(before: Said | null | undefined, after: Said): Said {
  if (!before) return after
  return {
    counts: [...before.counts, ...after.counts],
    vague: before.vague || after.vague,
    wanted: before.wanted || after.wanted,
    refused: before.refused || after.refused,
    mentions: [...before.mentions, ...after.mentions],
  }
}

export function readParts(clauses: Clause[]): {
  parts: Partial<Record<w.PartKind, Count>> & { finish?: true }
  mentions: Mentions
} {
  const said = new Map<Topic, Said | null>()
  for (const clause of clauses) {
    for (const [topic, next] of sayClause(clause)) said.set(topic, next === null ? null : both(said.get(topic), next))
    // "3 climbs first, 3 in the second half": of any part named so far
    if (countsUnnamed(clause.words)) for (const [topic, parts] of said) if (parts !== null) said.set(topic, { ...parts, vague: true })
  }
  const out: Partial<Record<w.PartKind, Count>> & { finish?: true } = {}
  const mentions: Mentions = {}
  for (const [topic, parts] of said) if (parts !== null && topic !== 'music') mentions[topic] = parts.mentions
  const finish = said.get('finish')
  if (finish?.wanted && !finish.refused) out.finish = true
  for (const kind of PART_KINDS) {
    const parts = said.get(kind)
    // asked for and refused in one text: unread
    if (!parts || parts.wanted === parts.refused) continue
    // one part counted twice is none of the numbers, the same one twice too
    const [only, second] = parts.counts
    out[kind] = parts.refused ? 0 : only !== undefined && second === undefined && !parts.vague ? only : 'some'
  }
  return { parts: out, mentions }
}
