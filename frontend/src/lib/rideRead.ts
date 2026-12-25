// What the instructor's words say about the ride, in en, sv and da (ADR 0043 section 5). Pure: no
// React, storage, catalogue or API. It is not the reading: `interpret_request` decides.
//
// Missing a wish is fine, a wrong reading is not (`rideClause`): a number tied to its field is read
// unless a known sign of doubt stands by it; a bare word only from a clause of known words.
//
// Known limits, accepted:
// - a number after a way of leaving out that `rideDoubt` lacks is read as wanted ("nix the 3 climbs");
// - a habit is read as a wish ("we usually do 8 sprints" reads 8);
// - a doubt said in a clause of its own that names nothing ("sprints, I hate them") is not carried back;
// - an effort word about one part, said far from it, can be taken for the class;
// - music is seen by music words and a few genres, never by an artist's name;
// - a bare number ("90") is no length.

import { MIN_LENGTH, readLength } from './rideLength'
import { judge, type Clause } from './rideClause'
import { BUILD, kindOf } from './rideKnown'
import { readParts } from './rideParts'
import { word, type Mention, type Mentions } from './ridePlaces'
import { saidBy, type Said } from './rideSaid'
import { clauses, clip, numberAt, placed, type Place } from './rideTokens'
import * as w from './rideWords'
import { MAX_LENGTH } from './rideSpan'
import { sportHint, type Sport } from './sportHint'

/** A number of parts, or "some": named without a number. */
export type Count = number | 'some'

export interface RideReading {
  sport: Sport
  /** Minutes, within the backend's bounds. */
  length?: number
  climbs?: Count
  sprints?: Count
  intervals?: Count
  /** A sprint at the end. */
  finish?: true
  /** Each effort harder than the last. */
  build?: true
  effort?: w.Effort
  steady?: true
  music?: 'named' | 'none'
}

const LEVELS = ['easy', 'moderate', 'hard'] as const

/** The effort word at `i`; Danish "let" only where it cannot be the English one. */
function levelAt(list: string[], i: number): w.Effort | undefined {
  const token = list[i] ?? ''
  if (token === 'let' && w.DANISH_EASY_BEFORE.has(list[i + 1] ?? '')) return 'easy'
  return LEVELS.find((effort) => w.EFFORT_WORDS[effort].has(token))
}

/** Whether the effort word at `i` is said of the class, not of a part or a stretch of it. */
function ofTheClass(list: string[], i: number, length: number | null): boolean {
  const next = list[i + 1] ?? ''
  const before = list[i - 1] ?? ''
  if (kindOf(next) !== null || kindOf(before) !== null) return false
  if ([list[i - 1], list[i - 2], next, list[i + 2]].some((other) => other !== undefined && w.NOT_THE_CLASS.has(other))) return false
  // "30 seconds hard", or "20 min hard" where 20 is not the class's length: a stretch of it
  return !w.SECOND_UNITS.has(before) && !(w.MINUTE_UNITS.has(before) && numberAt(list, i - 2) !== length)
}

/** The one effort the words give the class; two different efforts anywhere in the text is none. */
function readEffort(all: Clause[], length: number | null): { effort: w.Effort; mentions: Mention[] } | null {
  const said = new Set<w.Effort>()
  let found: w.Effort | null = null
  const mentions: Mention[] = []
  for (const { words, at, plain } of all) {
    words.forEach((_, i) => {
      const level = levelAt(words, i)
      if (level === undefined) return
      said.add(level)
      mentions.push(word(at[i]!))
      if (!plain) found = null
      else if (ofTheClass(words, i, length)) found = level
    })
  }
  return said.size === 1 && found !== null ? { effort: found, mentions } : null
}

function isSteady(list: string[], i: number): boolean {
  const token = list[i] ?? ''
  const zoneTwo = (token === 'zone' || token === 'zon') && numberAt(list, i + 1) === 2
  const even = ['jämnt', 'jämn', 'jævnt', 'jævn'].includes(token) && ['tempo', 'fart', 'pass', 'pas'].includes(list[i + 1] ?? '')
  return (zoneTwo || even || w.STEADY_WORDS.has(token)) && kindOf(list[i + 1] ?? '') === null
}

function isBuild(list: string[], i: number): boolean {
  const token = list[i] ?? ''
  return token === BUILD || w.BUILD_WORDS.has(token) || ((token === 'build' || token === 'building') && list[i + 1] === 'up')
}

/** What the last clause that touches a yes-or-no wish says: true only from a plain one. */
function wished(all: Clause[], here: (words: string[], i: number) => boolean): Mention[] | null {
  let found = false
  const mentions: Mention[] = []
  for (const { words, at, plain } of all) {
    const hits = words.flatMap((_, i) => (here(words, i) ? [word(at[i]!)] : []))
    mentions.push(...hits)
    if (hits.length > 0) found = plain
  }
  return found ? mentions : null
}

function readMusic(all: Clause[]): { music: 'named' | 'none'; mentions: Mention[] } | null {
  let found: 'named' | 'none' | null = null
  const mentions: Mention[] = []
  for (const { words, at, plain, refused } of all) {
    words.forEach((token, i) => {
      if (!w.MUSIC_WORDS.has(token)) return
      mentions.push(word(at[i]!))
      // a refused genre ("no metal") says neither
      const said = !refused.has(i) ? 'named' : w.MUSIC_ITSELF.has(token) ? 'none' : null
      if (!plain) found = null
      else if (said !== null && found !== 'none') found = said
    })
  }
  return found === null ? null : { music: found, mentions }
}

/** A sentence a correction wrote (`rideSaid`), and where it stands, its full stop with it. */
export type Sentence = Said & { at: Place }

/**
 * The clauses, judged, and apart from them the sentences that are a last word; a "no thanks" of its
 * own takes back the clause before it.
 */
function judged(text: string): { all: Clause[]; sentences: Sentence[] } {
  const { list, at } = placed(text)
  const out: Clause[] = []
  const sentences: Sentence[] = []
  for (const indexes of clauses(list)) {
    const words = indexes.map((i) => list[i]!)
    const said = saidBy(words)
    const [from, to] = [at[indexes[0]!]![0], at[indexes.at(-1)!]![1]]
    if (said !== null && isSentence(text, from, to)) {
      sentences.push({ ...said, at: [from, to + 1] })
      continue
    }
    const before = out.at(-1)
    const takesBack = words.every((token) => w.TAKE_BACK.has(token)) && !words.every((token) => ['thanks', 'tack', 'tak'].includes(token))
    if (before && takesBack) before.sound = before.plain = false
    else
      out.push(
        judge(
          words,
          indexes.map((i) => at[i]!),
        ),
      )
  }
  return { all: out, sentences }
}

/** A sentence of its own, with its full stop: "..., make it easy" after a comma is read as before. */
const isSentence = (text: string, from: number, to: number) =>
  text[to] === '.' && /(^|[.!?\n])[^\S\n]*$/.test(text.slice(0, from))

/** A sentence's word over whatever stood above it. */
function lastWord(out: RideReading, { field, value }: Sentence): void {
  if (field === 'length') {
    if (typeof value === 'number' && value >= MIN_LENGTH && value <= MAX_LENGTH) out.length = value
  } else if (field === 'music') out.music = 'named'
  else if (field === 'effort') out.effort = value as w.Effort
  else if (field === 'climbs' || field === 'sprints' || field === 'intervals') out[field] = value as number
  else if (field === 'finish' || field === 'build' || field === 'steady') delete out[field]
}

export interface Read {
  reading: RideReading
  /** Where each field that was read stands. */
  mentions: Mentions
  /** The correction sentences, in the order they stand. */
  sentences: Sentence[]
}

export function readPlaces(text: string): Read {
  const { all, sentences } = judged(text)
  const out: RideReading = { sport: sportHint(clip(text)) }
  const length = readLength(all)
  if (length !== null) out.length = length.minutes
  const { parts, mentions } = readParts(all)
  Object.assign(out, parts)
  if (length !== null) mentions.length = length.mentions
  const effort = readEffort(all, length?.minutes ?? null)
  if (effort !== null) [out.effort, mentions.effort] = [effort.effort, effort.mentions]
  const steady = wished(all, isSteady)
  if (steady !== null) [out.steady, mentions.steady] = [true, steady]
  const build = wished(all, isBuild)
  if (build !== null) [out.build, mentions.build] = [true, build]
  const music = readMusic(all)
  if (music !== null) [out.music, mentions.music] = [music.music, music.mentions]
  if (out.sport === 'running') mentions.sport = runningWords(text)
  for (const sentence of sentences) {
    lastWord(out, sentence)
    delete mentions[sentence.field]
  }
  return { reading: out, mentions, sentences }
}

/** The words that say running (`sportHint`), where they stand. */
function runningWords(text: string): Mention[] {
  return Array.from(clip(text).matchAll(/[\p{L}\p{N}]+/gu), (m) => m).flatMap((m) =>
    sportHint(m[0]) === 'running' ? [word([m.index, m.index + m[0].length])] : [],
  )
}

export const readRide = (text: string): RideReading => readPlaces(text).reading
