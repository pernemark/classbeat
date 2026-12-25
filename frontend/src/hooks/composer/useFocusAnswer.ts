import { useEffect, useRef, type RefObject } from 'react'
import { mayMoveFocus } from '../../lib/focusIsFree'

/**
 * The focus follows the class's next step once: when a sign-in made from it (`answer`, counted) turned it into
 * another step. The first change after the sign-in uses it up, whatever it is, so a message or a job that hides
 * the step and brings it back never takes the focus, and never from a place that is in use.
 */
export function useFocusAnswer(place: RefObject<HTMLElement | null>, step: string | null, answer: number): void {
  const seen = useRef({ step, answer })
  const waiting = useRef(false)
  useEffect(() => {
    const was = seen.current
    seen.current = { step, answer }
    if (answer !== was.answer) waiting.current = true
    if (step === was.step || !waiting.current) return
    waiting.current = false
    if (step !== null && mayMoveFocus()) place.current?.querySelector<HTMLElement>('a, button')?.focus()
  }, [place, step, answer])
}
