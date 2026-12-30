import { DAY_MS, dropKept, keepForADay, keptToday } from './dayStore'
import { MAX_REQUEST } from './startRequest'

// The words a visitor wrote on the front page, on their way to the start page (ADR 0043 section 6, #1663).
// They are personal text, so: this browser only, at most 24 hours, never in a URL or `return_to`, written
// only when the visitor opens a link that leads to sign-in, and read back only by the signed-in start
// page, which removes them. Signing out removes them too. The front page itself asks only whether there
// are any: it never shows words it finds, since they can be somebody else's. The one exception is a change
// of language on the front page, which is a new document: the same tab then takes its own words back.

export const WORDS_KEY = 'classbeat.words'
// The mark of a language change, in this tab only: the front page may take back its own words, once.
const CARRIED_KEY = 'classbeat.words-language'
/** A page load, with room for a slow network. */
export const CARRY_MS = 60 * 1000

/** Keeps `text` as it was written, over what an earlier press kept. A box with nothing in it changes nothing. */
export function keepWords(text: string, now = Date.now()): boolean {
  if (text.trim() === '') return false
  return keepForADay(WORDS_KEY, { words: text.slice(0, MAX_REQUEST) }, now)
}

/** The kept words, or null when there are none, they are too old or they are not what the box can hold. */
export function recallWords(now = Date.now()): string | null {
  const words = keptToday(WORDS_KEY, now)?.words
  return typeof words === 'string' && words.trim() !== '' && words.length <= MAX_REQUEST ? words : null
}

export function hasWaitingWords(now = Date.now()): boolean {
  return recallWords(now) !== null
}

export function forgetWords(): void {
  dropKept(WORDS_KEY)
}

function carryMark(): number | null {
  try {
    const mark = window.sessionStorage.getItem(CARRIED_KEY)
    return mark === null ? null : Number(mark)
  } catch {
    return null
  }
}

/**
 * Keeps the words over a change of language, or a reload for a chunk that did not load, for the next front page of this tab. Words that a press on a
 * sign-in link kept before (sign-up may be open in another tab) go along in the same entry, with their time.
 */
export function carryWords(text: string, now = Date.now()): void {
  if (text.trim() === '') return
  const own = carriedWords(now) // a second new document before the first was there: what was kept before it stays that
  const words = recallWords(now)
  const at = keptToday(WORDS_KEY, now)?.at
  const earlier = own !== null ? own.before : words !== null ? { words, at } : null
  const before = earlier === null ? {} : { before: earlier }
  try {
    // The mark first: without it the words would only be left behind.
    window.sessionStorage.setItem(CARRIED_KEY, String(now))
  } catch {
    return
  }
  if (!keepForADay(WORDS_KEY, { words: text.slice(0, MAX_REQUEST), ...before }, now)) dropCarryMark()
}

export interface Carried {
  words: string
  /** What was kept before the change of language, and is kept again after it. */
  before: { words: string; at: number } | null
}

/** What this tab carried over a change of language just now, else null (it only reads). */
export function carriedWords(now = Date.now()): Carried | null {
  const mark = carryMark()
  if (mark === null || !(now - mark >= 0 && now - mark < CARRY_MS)) return null
  const words = recallWords(now)
  const entry = keptToday(WORDS_KEY, now)
  // The entry is the one this tab made: another tab's newer words, or none, are not ours to take.
  if (words === null || entry?.at !== mark) return null
  const old = entry.before as { words?: unknown; at?: unknown } | null | undefined
  const before =
    typeof old?.words === 'string' && old.words.length <= MAX_REQUEST && typeof old.at === 'number' && now - old.at >= 0 && now - old.at < DAY_MS
      ? { words: old.words, at: old.at }
      : null
  return { words, before }
}

/**
 * The front page is there: what was carried is not kept any longer, and what was kept before is as it was.
 * After more than a minute only the mark goes, and the words wait like any others.
 */
export function settleCarried(now = Date.now()): void {
  const carried = carriedWords(now)
  dropCarryMark()
  if (carried === null) return
  if (carried.before === null) forgetWords()
  else keepForADay(WORDS_KEY, { words: carried.before.words }, carried.before.at)
}

function dropCarryMark(): void {
  try {
    window.sessionStorage.removeItem(CARRIED_KEY)
  } catch {
    // Nothing to remove.
  }
}

/** Run on every page load: what can no longer be used does not stay in the browser. */
export function sweepWords(now = Date.now()): void {
  const words = recallWords(now)
  const entry = keptToday(WORDS_KEY, now)
  if (words === null || entry === null) forgetWords()
  // A change of language whose new page never came: the words it brought along took the place of the earlier ones.
  else if (typeof entry.at === 'number' && 'before' in entry && now - entry.at >= CARRY_MS) keepForADay(WORDS_KEY, { words }, entry.at)
}

/** The visitor of the front page turns out to be signed in: what is in its box waits for the start page. */
export function keepForSignedIn(text: string): void {
  if (text !== recallWords()) keepWords(text)
}

/** Where a sign-in goes: what the link asked for, else the start page when words wait there. The path only. */
export function returnToWords(returnTo: string | null): string | null {
  return returnTo ?? (hasWaitingWords() ? '/classes/new' : null)
}
