// The text in the order it is written. A correction ("Make it 3 climbs.", `rideSaid`) voids what stands
// above it for its own field and nothing else: that field is then read from the correction on, by the
// ordinary rules, as if the text began there. What stands below it counts like in any other text. A clause that
// takes back what stands before it ("skip them", `rideRetract`) voids that too, and says nothing in its place. Pure.

import { judge, type Clause, type Sentence } from './rideClause'
import { kindOf } from './rideKnown'
import type { Field } from './rideListed'
import { leadsOn, takesBack, unnamed, type Back } from './rideRetract'
import { saidBy, sentenceFor } from './rideSaid'
import { spans } from './rideSpan'
import { isRun } from './sportWords'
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

/** Whether a clause has a word about the field, wanted, refused or in doubt. */
function speaksOf(field: Field, { words, unnamed: other }: Pick<Clause, 'words' | 'unnamed'>): boolean {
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
      return words.some(isRun)
  }
}

const PARTS: readonly Field[] = ['climbs', 'sprints', 'intervals', 'finish']
/** All but the sport, which changes what is sent: only a refusal of the sport itself takes it back. */
const CHIPS: readonly Field[] = [...PARTS, 'length', 'effort', 'build', 'steady', 'music']
const FIELDS: readonly Field[] = [...CHIPS, 'sport']

const namesAny = (words: string[]) => FIELDS.some((field) => speaksOf(field, { words, unnamed: null }))

/** What a clause names: its own field for a correction. */
const fieldsOf = (clause: Clause): Field[] =>
  clause.sentence !== null ? [clause.sentence.field] : FIELDS.filter((field) => speaksOf(field, clause))

/** The fields that are taken back of what stands before. */
function voided(before: Clause[], back: Set<Back>): Set<Field> {
  if (back.has('everything')) return new Set(CHIPS)
  const named = before.map(fieldsOf)
  const nearest = (among: readonly Field[]) => named.findLast((fields) => fields.some((field) => among.includes(field))) ?? []
  const last = nearest(FIELDS)
  const alone = back.has('sport') && last.every((field) => field === 'sport')
  const out = new Set(back.has('nearest') ? last.filter((field) => field !== 'sport' || alone) : [])
  if (!back.has('parts') && !back.has('both')) return out
  const parts = PARTS.filter((part) => named.some((fields) => fields.includes(part)))
  // "a sprint finish" is one thing, and speaks of two
  const kinds = parts.filter((part) => part !== 'finish').length
  // songs are several things too; a length or an effort is, only when nothing else can be meant
  const music = nearest([...PARTS, 'music']).includes('music')
  if ((parts.length === 0 && !music) || (back.has('both') && kinds < 2)) return new Set(CHIPS)
  for (const field of parts) out.add(field)
  if (music) out.add('music')
  return out
}

/** The clauses, judged, in the order they are written. */
export function inOrder(text: string): Clause[] {
  const { list, at } = placed(text)
  const out: Clause[] = []
  let led = false
  const parted = clauses(list)
  for (const [n, indexes] of parted.entries()) {
    const words = indexes.map((i) => list[i]!)
    const places = indexes.map((i) => at[i]!)
    const said = saidBy(words)
    const [from, to] = [places[0]![0], places.at(-1)![1]]
    if (said !== null && isSentence(text, from, to)) {
      out.push(corrected({ ...said, at: [from, to + 1] }))
      led = false
      continue
    }
    const back = takesBack(words, namesAny)
    const next = parted[n + 1]?.map((i) => list[i]!)
    if (back?.has('sport, if last') && !(next && namesAny(next))) back.add('sport')
    const clause = { ...judge(words, places), unnamed: unnamed(words, led) }
    out.push(back === null ? clause : { ...clause, unnamed: null, voids: voided(out, back) })
    led = back !== null || leadsOn(words)
  }
  return out
}

/** Which clauses a field is read from: from its last correction, or after it was last taken back, without the other fields' ones. */
export function readers(all: Clause[]): (field: Field, i: number) => boolean {
  const from = new Map<Field, number>()
  all.forEach(({ sentence, voids }, i) => {
    if (sentence !== null) from.set(sentence.field, i)
    for (const field of voids) from.set(field, i + 1)
  })
  return (field, i) => i >= (from.get(field) ?? 0) && (all[i]!.sentence?.field ?? field) === field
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
  return { at: sentence.at, answered: all.slice(i + 1).some((clause) => clause.voids.has(field) || (clause.sentence === null && speaksOf(field, clause))) }
}
