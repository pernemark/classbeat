// Words to tokens and clauses for `rideRead`: words, numbers and the marks that matter. Pure,
// linear in the text.

import { composed, plainSigns, unaccented } from './rideText'
import { DANISH_TWO_BEFORE, NUMBER_WORDS } from './rideWords'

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

export function tokens(text: string): string[] {
  // "45'" is 45 minutes; "80's" is not. An apostrophe inside a word keeps it whole ("don't").
  const cut = plainSigns(clip(text).toLowerCase()).replace(/(\d)'(?![\p{L}\d])/gu, '$1 min ')
  const raw = cut.match(/\d+(?:[.,]\d+)?|\p{L}+(?:'\p{L}+)*|[^\S\n]+|[\s\S]/gu) ?? []
  const words = raw.filter((token) => !/^[^\S\n]+$/.test(token))
  const out: string[] = []
  words.forEach((token, i) => {
    if (token === '-') {
      if (numberAt(words, i - 1) !== null && numberAt(words, i + 1) !== null) out.push(RANGE)
    } else if (/^[\p{L}\d]/u.test(token)) out.push(token === 'but' || token === 'men' ? BREAK : unaccented(token))
    else if (/^[.,;!\n]$/.test(token)) out.push(BREAK)
    else if (token === ':') out.push(token)
    // "can you make a 45 min class?" asks for it; any other question is doubt
    else if (token === '?') out.push(...(isRequest(words, i) ? [BREAK] : [DOUBT, BREAK]))
    else if (!/^["'“”«»()&]$/.test(token)) out.push(DOUBT)
  })
  return joinTens(out)
}

const REQUEST = /(^| )(can you|could you|can i have|can we have|can we get|kan du|kan ni|kan i|kan vi få|kan jag få|kan jeg få)( |$)/

/** Whether the sentence that ends at `i` is a request put as a question. */
function isRequest(words: string[], i: number): boolean {
  let from = i - 1
  while (from >= 0 && !/^[.!?\n]$/.test(words[from] ?? '')) from -= 1
  return REQUEST.test(words.slice(from + 1, i).join(' '))
}

export function clauses(list: string[]): string[][] {
  const out: string[][] = [[]]
  for (const token of list) {
    if (token === BREAK) out.push([])
    else out.at(-1)?.push(token)
  }
  return out.filter((clause) => clause.length > 0)
}

/** "forty five" and "forty-five" are one number. */
function joinTens(list: string[]): string[] {
  const out: string[] = []
  for (const token of list) {
    const before = NUMBER_WORDS.get(out.at(-1) ?? '')
    const unit = NUMBER_WORDS.get(token)
    if (before !== undefined && before >= 20 && before % 10 === 0 && unit !== undefined && unit < 10) out[out.length - 1] = String(before + unit)
    else out.push(token)
  }
  return out
}

/** The number a token says (digits with "," or ".", or a number word), else null. No articles. */
export function numberAt(list: string[], i: number): number | null {
  const token = list[i]
  if (token === undefined) return null
  if (/^\d/.test(token)) return Number(token.replace(',', '.'))
  if (token === 'to' && !DANISH_TWO_BEFORE.has(list[i + 1] ?? '')) return null
  return NUMBER_WORDS.get(token) ?? null
}
