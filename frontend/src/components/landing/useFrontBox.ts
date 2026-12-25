import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { MAX_REQUEST } from '../../lib/startRequest'
import { forgetWords, hasWaitingWords, keepWords } from '../../lib/waitingWords'
import { splitPath } from '../../router/paths'

/** Marks the box, so that the client finds the prerendered one it is about to replace. */
export const FRONT_BOX = 'data-front-box'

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
 * The words in the front page's box (ADR 0043 section 6, #1663). They live in the page until the visitor
 * presses a link that leads to sign-in, here or in the header; only then are they kept for the start page.
 */
export function useFrontBox(box: RefObject<HTMLTextAreaElement | null>) {
  const [early] = useState(earlyBox)
  const [words, setWords] = useState(() => early?.area.value.slice(0, MAX_REQUEST) ?? '')
  // Whether words are kept already, from this visit or an earlier one. Never which: see `waitingWords.ts`.
  const [waiting, setWaiting] = useState(() => typeof window !== 'undefined' && hasWaitingWords())
  const kept = useRef<string | null>(null)

  // The takeover replaces the prerendered box (createRoot): the last key, the focus and the caret go along.
  useLayoutEffect(() => {
    if (early === null || box.current === null) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a key can arrive between the render and the takeover
    setWords(early.area.value.slice(0, MAX_REQUEST))
    if (!early.focused) return
    box.current.focus({ preventScroll: true })
    box.current.setSelectionRange(early.area.selectionStart, early.area.selectionEnd)
  }, [early, box])

  useEffect(() => {
    const leave = (event: MouseEvent) => {
      if (!leadsToSignIn(event.target)) return
      const text = box.current?.value ?? ''
      if (!keepWords(text)) return
      kept.current = text
      setWaiting(true)
    }
    // Back from sign-in to a page the browser had set aside: words that were used or removed since then
    // (the start page, a sign-out) are not left standing in the box.
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      const still = hasWaitingWords()
      setWaiting(still)
      if (!still && kept.current !== null) {
        kept.current = null
        setWords('')
      }
    }
    // Capture: before the link's own handler leaves the page. `auxclick` is the middle button's new tab.
    document.addEventListener('click', leave, true)
    document.addEventListener('auxclick', leave, true)
    window.addEventListener('pageshow', back)
    return () => {
      document.removeEventListener('click', leave, true)
      document.removeEventListener('auxclick', leave, true)
      window.removeEventListener('pageshow', back)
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
