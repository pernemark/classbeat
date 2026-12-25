import { useState, type RefObject } from 'react'
import { useLocale } from '../../i18n/I18n'
import type { CorrectLocale, Value } from '../../lib/rideCorrect'
import type { Field } from '../../lib/rideListed'
import type { RideReader } from '../../lib/rideReader'

/**
 * Puts `next` in the box as if it had been typed, so that the browser's own undo takes it back. Where
 * the browser cannot do that, the words are set through `change`.
 */
function writeInto(reader: RideReader, box: HTMLTextAreaElement | null, next: string, change: (text: string) => void): void {
  if (box !== null && typeof document.execCommand === 'function') {
    const { start, end, insert } = reader.editBetween(box.value, next)
    const held = document.activeElement
    box.focus({ preventScroll: true })
    box.setSelectionRange(start, end)
    if (insert === '') document.execCommand('delete')
    else document.execCommand('insertText', false, insert)
    // Focus goes back, so that a phone's keyboard does not stay up after a tap.
    if (held instanceof HTMLElement) held.focus({ preventScroll: true })
    if (box.value === next) return
  }
  change(next)
}

/**
 * Corrections of what was read, as edits of the words, with the last one to take back (#1662). `letGo`: the
 * sport is about to be corrected in the words, so a sport picked by hand gives way to them. Without a reader
 * nothing was read, so there is nothing to correct.
 */
export function useWordsEditWith(
  reader: RideReader | null,
  words: string,
  box: RefObject<HTMLTextAreaElement | null>,
  change: (text: string) => void,
  letGo?: () => void,
) {
  const { locale } = useLocale()
  const [last, setLast] = useState<{ before: string; after: string; field: Field } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  // Which field's words were last written, and how many times: focus is put back by it.
  const [written, setWritten] = useState<{ field: Field; times: number } | null>(null)
  const wrote = (field: Field) => {
    setWritten((held) => ({ field, times: (held?.times ?? 0) + 1 }))
  }
  return {
    written,
    /** A choice made outside the words ("No music"): focus is put back as after an edit. */
    chose: wrote,
    /** Whether the words could be changed so that the field reads as `value`. */
    correct(field: Field, value: Value): void {
      if (reader === null) return
      const next = reader.correctWords(words, field, value, locale as CorrectLocale)
      if (next === null) {
        setFailed(words)
        return
      }
      setFailed(null)
      setLast({ before: words, after: next, field })
      wrote(field)
      if (field === 'sport') letGo?.()
      writeInto(reader, box.current, next, change)
    },
    /** Shown until the instructor types on. */
    undo:
      reader !== null && last !== null && last.after === words
        ? () => {
            setLast(null)
            wrote(last.field)
            writeInto(reader, box.current, last.before, change)
          }
        : null,
    failed: failed === words,
  }
}

export type WordsEdit = ReturnType<typeof useWordsEditWith>
