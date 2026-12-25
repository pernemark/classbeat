// The text in the order it is written. A correction ("Make it 3 climbs.", `rideSaid`) voids what stands
// above it for its own field and nothing else: that field is then read from the correction on, by the
// ordinary rules, as if the text began there. What stands below it counts like in any other text. Pure.

import { judge, type Clause, type Sentence } from './rideClause'
import { kindOf } from './rideKnown'
import type { Field } from './rideListed'
import { leadsOn, takesBack, unnamed } from './rideRetract'
import { saidBy, sentenceFor } from './rideSaid'
import { spans } from './rideSpan'
import { clauses, placed, tokens, type Place } from './rideTokens'
import { isBuild, isSteady, saysEffort } from './rideWishes'
import * as w from './rideWords'

/** A sentence of its own, with its full stop: "..., make it easy" after a comma is read as before. */
const isSentence = (text: string, from: number, to: number) =>
  text[to] === '.' && /(^|[.!?\n])[^\S\n]*$/.test(text.slice(0, from))

/** A correction as a clause: it says the same in every language, so it is read in one. */
function corrected(sentence: Sentence): Clause {
  const words = tokens(sentenceFor('en', sentence.field, sentence.value)!).filter((token) => /[\p{L}\d]/u.test(token))
  return { ...judge(words, words.map(() => sentence.at)), sentence }
}

/** The clauses, judged, in order; a "no thanks" of its own takes back the last one that said something. */
export function inOrder(text: string): Clause[] {
  const { list, at } = placed(text)
  const out: Clause[] = []
  let last: Clause | undefined
  let led = false
  for (const indexes of clauses(list)) {
    const words = indexes.map((i) => list[i]!)
    const places = indexes.map((i) => at[i]!)
    const said = saidBy(words)
    const [from, to] = [places[0]![0], places.at(-1)![1]]
    if (said !== null && isSentence(text, from, to)) {
      out.push((last = corrected({ ...said, at: [from, to + 1] })))
      led = false
      continue
    }
    if (last !== undefined && takesBack(words)) {
      last.sound = last.plain = false
      last.takenBack = led = true
      continue
    }
    const clause = { ...judge(words, places), unnamed: unnamed(words, led) }
    out.push(clause)
    led = leadsOn(words)
    if (!led) last = clause
  }
  return out
}

/** Which clauses a field is read from: from its last correction on, without the other fields' ones. */
export function readers(all: Clause[]): (field: Field, i: number) => boolean {
  const from = new Map<Field, number>()
  all.forEach(({ sentence }, i) => {
    if (sentence !== null) from.set(sentence.field, i)
  })
  return (field, i) => i >= (from.get(field) ?? 0) && (all[i]!.sentence?.field ?? field) === field
}

/** Whether a clause has a word about the field, wanted, refused or in doubt. */
function speaksOf(field: Field, { words, unnamed: other }: Clause): boolean {
  switch (field) {
    case 'length':
      return other?.length === true || spans(words).length > 0
    case 'climbs':
    case 'sprints':
    case 'intervals':
      return other?.counts === true || words.some((token) => kindOf(token) === field)
    case 'finish':
      return words.some((token) => w.FINISH_WORDS.has(token) || kindOf(token) === 'sprints')
    case 'effort':
      return saysEffort(words)
    case 'build':
      return words.some((_, i) => isBuild(words, i))
    case 'steady':
      return words.some((_, i) => isSteady(words, i))
    case 'music':
      return words.some((token) => w.MUSIC_WORDS.has(token))
    default:
      return true
  }
}

export interface Own {
  /** The field's last correction, with its full stop. */
  at: Place
  /** Something below it speaks of the field, or takes it back. */
  answered: boolean
}

/** The field's last correction, or null. */
export function lastSentence(all: Clause[], field: Field): Own | null {
  const i = all.findLastIndex(({ sentence }) => sentence?.field === field)
  const sentence = all[i]?.sentence
  if (!sentence) return null
  return { at: sentence.at, answered: all[i]!.takenBack || all.slice(i + 1).some((clause) => clause.sentence === null && speaksOf(field, clause)) }
}
