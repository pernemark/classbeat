import { useEffect, type RefObject } from 'react'
import type { TFunction } from '../../i18n/t'
import { forgetExample } from '../../lib/exampleHandoff'
import { forgetWords } from '../../lib/waitingWords'
import { exampleKey, type ExampleSlug } from '../../publicSite/examples'

/** What another page hands to the start screens: an example's slug (PP6), or the front page's words (#1663). */
export type Handed = { from: 'example'; slug: ExampleSlug } | { from: 'words'; text: string }

export function handedText(t: TFunction, handed: Handed | null): string | null {
  if (handed === null) return null
  return handed.from === 'words' ? handed.text : t(exampleKey(handed.slug, 'prompt'))
}

/**
 * The start screen has put `handed` in its box: it takes focus and is removed from the browser. It only
 * fills the box: nothing is sent until the instructor presses the button. While the button is `blocked`
 * (Spotify must be connected first, on another page) the visitor's words stay kept for the way back.
 */
export function useHanded(handed: Handed | null, box: RefObject<HTMLTextAreaElement | null>, blocked: boolean): void {
  const from = handed?.from ?? null
  useEffect(() => {
    if (from !== null) box.current?.focus()
  }, [from, box])
  useEffect(() => {
    if (from === 'example') forgetExample()
    else if (from === 'words' && !blocked) forgetWords()
  }, [from, blocked])
}
