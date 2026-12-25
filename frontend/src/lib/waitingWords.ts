import { dropKept, keepForADay, keptToday } from './dayStore'
import { MAX_REQUEST } from './startRequest'

// The words a visitor wrote on the front page, on their way to the start page (ADR 0043 section 6, #1663).
// They are personal text, so: this browser only, at most 24 hours, never in a URL or `return_to`, written
// only when the visitor presses a link that leads to sign-in, and read back only by the signed-in start
// page, which removes them. Signing out removes them too. The front page itself asks only whether there
// are any: it never shows words it finds, since they can be somebody else's.

const KEY = 'classbeat.words'

/** Keeps `text` as it was written, over what an earlier press kept. A box with nothing in it changes nothing. */
export function keepWords(text: string, now = Date.now()): boolean {
  if (text.trim() === '') return false
  return keepForADay(KEY, { words: text.slice(0, MAX_REQUEST) }, now)
}

/** The kept words, or null when there are none, they are too old or they are not what the box can hold. */
export function recallWords(now = Date.now()): string | null {
  const words = keptToday(KEY, now)?.words
  return typeof words === 'string' && words.trim() !== '' && words.length <= MAX_REQUEST ? words : null
}

export function hasWaitingWords(now = Date.now()): boolean {
  return recallWords(now) !== null
}

export function forgetWords(): void {
  dropKept(KEY)
}

/** Run on every page load: what can no longer be used does not stay in the browser. */
export function sweepWords(now = Date.now()): void {
  if (!hasWaitingWords(now)) forgetWords()
}

/** Where a sign-in goes: what the link asked for, else the start page when words wait there. The path only. */
export function returnToWords(returnTo: string | null): string | null {
  return returnTo ?? (hasWaitingWords() ? '/classes/new' : null)
}
