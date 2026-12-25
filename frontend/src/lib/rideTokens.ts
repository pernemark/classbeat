// Words to tokens and clauses for `rideRead`: words, numbers and the marks that matter. Pure,
// linear in the text.

import { composed, plainSigns, unaccented } from './rideText'
import { DANISH_TWO_BEFORE, ENGLISH_BEFORE, NUMBER_WORDS, RANGE_LINKS, TENS_AND_UNITS } from './rideWords'

/** Longer texts are cut here: the sketch is rough, and it is drawn while the instructor types. */
export const MAX_CHARS = 2000

/** A sentence, comma, line or "but" ends a clause: nothing reaches across it. */
export const BREAK = '|'
/** "45-50": a range. Other hyphens ("warm-up", "5-min") just separate words. */
export const RANGE = '-'
/** "sprints: 8" keeps its colon. */
export const COLON = ':'
/** A question, or a sign the reader does not know ("~45", "45+"): its clause is in doubt. */
export const DOUBT = '?'

/** The part of a text that is read. Cut twice: composing a letter shortens the text. */
export const clip = (text: string) => composed(text.slice(0, 3 * MAX_CHARS)).slice(0, MAX_CHARS)

/** Where something stands in the instructor's own text: from and to, in its characters. */
export type Place = readonly [start: number, end: number]

/**
 * The text as it is read (composed, lower case, plain signs), with where each of its characters stands
 * in the text as typed: a correction changes the instructor's own characters and no others.
 */
function normalised(text: string): { read: string; at: Place[] } {
  let read = ''
  let composedLength = 0
  const at: Place[] = []
  const add = (piece: string, place: Place) => {
    read += piece
    for (let i = 0; i < piece.length; i += 1) at.push(place)
  }
  for (const m of text.slice(0, 3 * MAX_CHARS).matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const whole = composed(m[0])
    if (composedLength >= MAX_CHARS) break
    composedLength += whole.length
    add(plainSigns(whole.toLowerCase()), [m.index, m.index + m[0].length])
  }
  // "45'" is 45 minutes; "80's" is not. An apostrophe inside a word keeps it whole ("don't").
  const minutes = new Set(Array.from(read.matchAll(/(?<=\d)'(?![\p{L}\d])/gu), (m) => m.index))
  if (minutes.size === 0) return { read, at }
  const [before, places] = [read, at.slice()]
  read = ''
  at.length = 0
  for (let i = 0; i < before.length; i += 1) add(minutes.has(i) ? ' min ' : before[i]!, places[i]!)
  return { read, at }
}

/** The words, numbers and marks of a text, and where each stands in it. */
export function placed(text: string): { list: string[]; at: Place[] } {
  const { read, at } = normalised(text)
  const raw = Array.from(read.matchAll(/\d+(?:[.,]\d+)?|\p{L}+(?:'\p{L}+)*|[^\S\n]+|[\s\S]/gu)).filter((m) => !/^[^\S\n]+$/.test(m[0]))
  const words = raw.map((m) => m[0])
  const out: string[] = []
  const places: Place[] = []
  words.forEach((token, i) => {
    const index = raw[i]!.index
    const place: Place = [at[index]![0], at[index + token.length - 1]![1]]
    const push = (...made: string[]) => {
      for (const one of made) {
        out.push(one)
        places.push(place)
      }
    }
    if (token === '-') {
      // da "to-tre bakker" too
      if ((numberAt(words, i - 1) !== null || words[i - 1] === 'to') && numberAt(words, i + 1) !== null) push(RANGE)
    } else if (/^[\p{L}\d]/u.test(token)) push(token === 'but' || token === 'men' ? BREAK : unaccented(token))
    else if (/^[.,;!\n]$/.test(token)) push(BREAK)
    else if (token === ':') push(token)
    // "can you make a 45 min class?" asks for it; any other question is doubt
    else if (token === '?') push(...(isRequest(words, i) ? [BREAK] : [DOUBT, BREAK]))
    else if (!/^["'“”«»()&]$/.test(token)) push(DOUBT)
  })
  return joinTens(out, places)
}

export const tokens = (text: string): string[] => placed(text).list

const REQUEST = /(^| )(can you|could you|can i have|can we have|can we get|kan du|kan ni|kan i|kan vi få|kan jag få|kan jeg få)( |$)/

/** Whether the sentence that ends at `i` is a request put as a question. */
function isRequest(words: string[], i: number): boolean {
  let from = i - 1
  while (from >= 0 && !/^[.!?\n]$/.test(words[from] ?? '')) from -= 1
  return REQUEST.test(words.slice(from + 1, i).join(' '))
}

/** The clauses, each as the places of its tokens in the list. */
export function clauses(list: string[]): number[][] {
  const out: number[][] = [[]]
  list.forEach((token, i) => {
    if (token === BREAK) out.push([])
    else out.at(-1)?.push(i)
  })
  return out.filter((clause) => clause.length > 0)
}

/** "forty five" and "forty-five" are one number, not two and no range. */
function joinTens(list: string[], places: Place[]): { list: string[]; at: Place[] } {
  const out: string[] = []
  const at: Place[] = []
  list.forEach((token, i) => {
    const hyphen = out.at(-1) === RANGE ? 1 : 0
    const before = out.at(-1 - hyphen) ?? ''
    // of one language: in "thirty to forty-five" the "to" is no Danish two
    if (TENS_AND_UNITS.some(([tens, units]) => tens.has(before) && units.has(token))) {
      out.length -= hyphen
      at.length -= hyphen
      out[out.length - 1] = String(NUMBER_WORDS.get(before)! + NUMBER_WORDS.get(token)!)
      at[at.length - 1] = [at.at(-1)![0], places[i]![1]]
    } else {
      out.push(token)
      at.push(places[i]!)
    }
  })
  return { list: out, at }
}

/** The number a token says (digits with "," or ".", or a number word), else null. No articles. */
export function numberAt(list: string[], i: number): number | null {
  const token = list[i]
  if (token === undefined) return null
  if (/^\d/.test(token)) return Number(token.replace(',', '.'))
  if (token === 'to' && !DANISH_TWO_BEFORE.has(list[i + 1] ?? '')) return null
  if (token === 'fire' && ENGLISH_BEFORE.has(list[i - 1] ?? '')) return null
  return NUMBER_WORDS.get(token) ?? null
}

/** The lower end of the range whose upper end stands at `i` ("30 to 45", da "to til tre"), else null. */
export function lowEnd(list: string[], i: number): number | null {
  if (!RANGE_LINKS.has(list[i - 1] ?? '')) return null
  return numberAt(list, i - 2) ?? (list[i - 2] === 'to' && list[i - 1] !== 'to' ? 2 : null)
}
