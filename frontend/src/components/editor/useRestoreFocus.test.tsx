import { render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, it } from 'vitest'
import { useRestoreFocus } from './useRestoreFocus'

function Harness({ busy, outsideDisabled }: { busy: boolean; outsideDisabled: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  useRestoreFocus(root, busy)
  return (
    <>
      <div ref={root}>
        <button type="button">inside</button>
      </div>
      <button type="button" disabled={outsideDisabled}>outside</button>
    </>
  )
}

describe('focus left on a disabled control', () => {
  // jsdom keeps a disabled control active; Chromium does too, until it next renders.
  it('counts as lost: it goes back to the control that had it', () => {
    const { rerender } = render(<Harness busy={false} outsideDisabled={false} />)
    const inside = screen.getByRole('button', { name: 'inside' })
    inside.focus()
    screen.getByRole('button', { name: 'outside' }).focus()
    rerender(<Harness busy outsideDisabled />)
    rerender(<Harness busy={false} outsideDisabled />)
    expect(document.activeElement).toBe(inside)
  })
})
