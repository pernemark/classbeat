// Words to tokens for `rideRead`: words, numbers and breaks. Pure, linear in the text.

import { DANISH_TWO_BEFORE, NUMBER_WORDS } from './rideWords'

/** Longer texts are cut here: the sketch is rough, and it is drawn while the instructor types. */
export const MAX_CHARS = 2000

/** A clause ends: no number, negation or unit reaches across it. */
export const BREAK = '|'
/** "sprints: 8" keeps its colon; a clause ends there for everything else. */
export const COLON = ':'
export const isBreak = (token: string) => token === BREAK || token === COLON
/** "45-50": a range. Other hyphens ("warm-up", "5-min") just separate words. */
export const RANGE = '-'

export function tokens(text: string): string[] {
  // "45'" is 45 minutes; "80's" is not
  const cut = text.slice(0, MAX_CHARS).normalize('NFC').toLowerCase().replace(/(\d)['′’](?![\p{L}\d])/gu, '$1 min ')
  const raw = cut.match(/\d+(?:[.,]\d+)?|\p{L}+|×|[-–—]|[.,;:!?()\n]/gu) ?? []
  const out: string[] = []
  raw.forEach((token, i) => {
    if (token === '-' || token === '–' || token === '—') {
      if (numberAt(raw, i - 1) !== null && numberAt(raw, i + 1) !== null) out.push(RANGE)
    } else out.push(/^[.,;!?()\n]$/.test(token) ? BREAK : token)
  })
  return joinTens(out)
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
