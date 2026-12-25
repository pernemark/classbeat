import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { NoticeIcon } from './NoticeIcon'

interface Props {
  /** What may have happened, then what to do next: whole sentences, one per paragraph. */
  children: readonly string[]
  /** Buttons and links that go on from here. */
  actions?: ReactNode
  /** The page is still finding out: said politely and quietly, since nothing is wrong yet (ADR 0043: a wait is no notice). */
  checking?: boolean
}

/** Nothing holds the focus, or only a button that was switched off while it waited. */
function focusIsFree(): boolean {
  const held = document.activeElement
  return held === null || held === document.body || held.matches(':disabled')
}

/**
 * The user is still where the write was sent from: anywhere in the card of the notice (a field, where Enter
 * sent the form). A notice outside every card (the page frame's, for what a menu or another card sent) knows
 * no such place: there a focused button may be the one that sent it, and a field never is.
 */
function focusIsNear(box: HTMLElement): boolean {
  const card = box.closest('section, form, [role="dialog"], [role="region"]')
  return card === null ? document.activeElement instanceof HTMLButtonElement : card.contains(document.activeElement)
}

/**
 * What a form says when the answer to a write is late or lost (`useWrite`). The whole text is one alert,
 * so a screen reader hears what to do as well. It takes the focus only where that takes it from nobody.
 * Someone still at what sent the write keeps the focus and has the notice scrolled into view; the page of
 * someone who went on elsewhere is not moved. Shown again with another text, it is announced again.
 */
export function UnknownNotice({ children, actions, checking = false }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const text = children.join('\n')

  useLayoutEffect(() => {
    const node = box.current
    if (node === null) return
    if (focusIsFree()) node.focus()
    else if (focusIsNear(node)) {
      // `nearest` does nothing when it is in view. At once, so there is no motion to reduce.
      node.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
    }
  }, [text])

  const lines = children.map((line) => (
    <p key={line} className="m-0">
      {line}
    </p>
  ))
  return (
    // The margins are the page's top bar and, on a phone, its tab bar, which would cover it.
    <div ref={box} tabIndex={-1} className="mb-4 flex scroll-mt-20 scroll-mb-28 flex-col items-start gap-3" data-testid="unknown-outcome">
      {checking ? (
        <div key={text} role="status" className="flex flex-col gap-2 text-muted">
          {lines}
        </div>
      ) : (
        <div key={text} role="alert" className="notice m-0 flex flex-col gap-2" data-kind="error">
          <NoticeIcon kind="error" />
          {lines}
        </div>
      )}
      {actions}
    </div>
  )
}
