import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { keepTabInside, lockPageBehind } from '../lib/modalLock'
import { focusedControl, returnFocus } from '../lib/returnFocus'
import { SlowWrite } from '../components/Loading'

const giveBack = (before: HTMLElement | null) => {
  returnFocus(before, true)
}

/**
 * Where a guard prompt (recent authentication, step-up) is shown: a layer of its own at the end of
 * `<body>`, above everything else, the page and any open dialog `inert` behind it while it shows.
 * A prompt asked for from inside a dialog (Connect Spotify, say) would otherwise sit in the page
 * that dialog made `inert`: visible, but nothing in it could be typed in or clicked. Focus moves
 * into the prompt, Tab stays inside it, and focus goes back where it was when the prompt goes.
 */
export function PromptLayer({
  labelledBy,
  describedBy,
  onLeave = giveBack,
  children,
}: {
  labelledBy: string
  describedBy?: string
  /** Returns the focus; `before`: what had it when the prompt opened. The same function while it is open. */
  onLeave?: (before: HTMLElement | null) => void
  children: ReactNode
}) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    if (node === null) return undefined
    const before = focusedControl()
    const unlock = lockPageBehind(node)
    node.querySelector<HTMLElement>('[role="dialog"]')?.focus()
    return () => {
      unlock()
      onLeave(before)
    }
  }, [node, onLeave])

  return createPortal(
    <div ref={setNode} className="overlay z-60">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        onKeyDown={(event) => {
          keepTabInside(event, event.currentTarget)
        }}
      >
        {children}
        <SlowWrite className="mt-3" />
      </div>
    </div>,
    document.body,
  )
}
