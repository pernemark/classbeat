import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { isReloading } from '../../lib/chunkReload'
import { FRONT_BOX } from '../../lib/frontBox'
import { MAX_REQUEST } from '../../lib/startRequest'
import { carriedWords, carryWords, forgetWords, hasWaitingWords, keepWords, settleCarried, WORDS_KEY } from '../../lib/waitingWords'
import { splitPath } from '../../router/paths'
import { LANGUAGE_PICKER } from '../pickerMark'

/** The box of the prerendered page, which a visitor may have typed in before the scripts ran. */
function earlyBox() {
  if (typeof document === 'undefined') return null
  const area = document.querySelector<HTMLTextAreaElement>(`[${FRONT_BOX}]`)
  return area === null ? null : { area, focused: document.activeElement === area }
}

/** The page a followed link goes to, when that page signs a visitor in or up. */
function leadsToSignIn(target: EventTarget | null): boolean {
  const link = target instanceof Element ? target.closest('a') : null
  return link !== null && ['/signin', '/signup'].includes(splitPath(link.pathname).path)
}

/**
 * Whether the press opens the link: the left button or a key (both a `click`), or the middle button's new tab.
 * `auxclick` comes for the right button too, which opens only a menu; Alt with a click downloads.
 */
function opensLink(event: MouseEvent): boolean {
  return !event.altKey && event.button === (event.type === 'auxclick' ? 1 : 0)
}

/**
 * The words in the front page's box (ADR 0043 section 6, #1663). They live in the page until the visitor
 * opens a link that leads to sign-in, here or in the header; only then are they kept for the start page.
 * A change of language keeps them the same way, and the page in the new language takes them back.
 */
export function useFrontBox(box: RefObject<HTMLTextAreaElement | null>) {
  const [early] = useState(earlyBox)
  const typed = early?.area.value.slice(0, MAX_REQUEST) ?? ''
  const [carried] = useState(() => (typeof window === 'undefined' ? null : carriedWords()))
  // What was typed in the new page already is newer than what the change of language brought along.
  const [words, setWords] = useState(typed !== '' ? typed : (carried?.words ?? ''))
  // Whether words are kept already, from this visit or an earlier one. Never which: see `waitingWords.ts`.
  const [waiting, setWaiting] = useState(() => typeof window !== 'undefined' && (carried === null ? hasWaitingWords() : carried.before !== null))
  const kept = useRef<string | null>(carried?.before?.words ?? null)

  // The takeover replaces the prerendered box (createRoot): the last key, the focus and the caret go along.
  useLayoutEffect(() => {
    if (early === null || box.current === null) return
    const last = early.area.value.slice(0, MAX_REQUEST)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a key can arrive between the render and the takeover
    if (last !== '') setWords(last)
    if (!early.focused) return
    box.current.focus({ preventScroll: true })
    box.current.setSelectionRange(early.area.selectionStart, early.area.selectionEnd)
  }, [early, box])

  useEffect(() => {
    if (!isReloading()) settleCarried() // else the words are on their way to the page after this one
  }, [])

  useEffect(() => {
    const leave = (event: MouseEvent) => {
      if (!opensLink(event) || !leadsToSignIn(event.target)) return
      const text = box.current?.value ?? ''
      if (!keepWords(text)) return
      kept.current = text
      setWaiting(true)
    }
    const changeLanguage = (event: Event) => {
      if (event.target instanceof Element && event.target.matches(`[${LANGUAGE_PICKER}]`)) carryWords(box.current?.value ?? '')
    }
    // Words that were used or removed since they were kept (the start page, a sign-out) are not left standing
    // in the box, whether another tab did it or the browser brings back a page it had set aside.
    const follow = () => {
      const still = hasWaitingWords()
      setWaiting(still)
      if (still || kept.current === null) return
      if (box.current?.value === kept.current) setWords('')
      kept.current = null
    }
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) follow()
    }
    const elsewhere = (event: StorageEvent) => {
      if (event.key === WORDS_KEY || event.key === null) follow()
    }
    // Capture: before the link's or the picker's own handler leaves the page.
    document.addEventListener('click', leave, true)
    document.addEventListener('auxclick', leave, true)
    document.addEventListener('change', changeLanguage, true)
    window.addEventListener('pageshow', back)
    window.addEventListener('storage', elsewhere)
    return () => {
      document.removeEventListener('click', leave, true)
      document.removeEventListener('auxclick', leave, true)
      document.removeEventListener('change', changeLanguage, true)
      window.removeEventListener('pageshow', back)
      window.removeEventListener('storage', elsewhere)
    }
  }, [box])

  return {
    words,
    setWords,
    waiting,
    /** Deletes the kept words, and the box's when they are the same ones. */
    forget: (): void => {
      forgetWords()
      setWaiting(false)
      if (kept.current !== null && kept.current === words) setWords('')
      kept.current = null
      box.current?.focus({ preventScroll: true }) // the button that was pressed is gone
    },
  }
}
