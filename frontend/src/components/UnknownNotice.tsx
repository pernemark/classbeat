import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { focusIsFree } from '../lib/focusIsFree'

interface Props {
  /** What may have happened, then what to do next: whole sentences, one per paragraph. */
  children: readonly string[]
  /** Buttons and links that go on from here. */
  actions?: ReactNode
  /** The page is still finding out: said politely, and nothing is wrong yet. */
  checking?: boolean
}

/**
 * What a form says when the answer to a write is late or lost (`useWrite`). The whole text is one alert,
 * so a screen reader hears what to do as well. It takes the focus only where that takes it from nobody:
 * someone typing keeps their place. Shown again with another text, it is announced again.
 */
export function UnknownNotice({ children, actions, checking = false }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const text = children.join('\n')

  useLayoutEffect(() => {
    const node = box.current
    if (node === null) return
    if (focusIsFree()) node.focus()
    else if (document.activeElement instanceof HTMLButtonElement) node.scrollIntoView?.({ block: 'nearest' })
  }, [text])

  return (
    <div ref={box} tabIndex={-1} className="mb-4 flex flex-col items-start gap-3" data-testid="unknown-outcome">
      <div
        key={text}
        role={checking ? 'status' : 'alert'}
        className="notice m-0 flex flex-col gap-2"
        data-kind={checking ? 'info' : 'error'}
      >
        {children.map((line) => (
          <p key={line} className="m-0">
            {line}
          </p>
        ))}
      </div>
      {actions}
    </div>
  )
}
