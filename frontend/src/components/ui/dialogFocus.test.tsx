import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { Dialog, DialogContent, DialogTitle } from './dialog'

// #1688 (from #1664): a dialog opened by state has no trigger, and the focus ended on <body> when it closed.

function Opened({ goes = false }: { goes?: boolean }) {
  const [open, setOpen] = useState(false)
  const [gone, setGone] = useState(false)
  return (
    <main id="main-content" tabIndex={-1}>
      {gone ? null : (
        <button
          type="button"
          onClick={() => {
            setOpen(true)
          }}
        >
          Connect
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Sign in</DialogTitle>
          <input
            aria-label="Email"
            autoFocus
            onChange={() => {
              setGone(goes)
            }}
          />
        </DialogContent>
      </Dialog>
    </main>
  )
}

async function openAndClose(type: boolean) {
  const opener = screen.getByRole('button', { name: 'Connect' })
  opener.focus()
  fireEvent.click(opener)
  const input = await screen.findByLabelText('Email')
  input.focus()
  if (type) fireEvent.change(input, { target: { value: 'a' } })
  fireEvent.keyDown(input, { key: 'Escape' })
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  return opener
}

describe('a dialog opened by state', () => {
  it('gives the focus back to what had it when the dialog opened', async () => {
    render(<Opened />)
    const opener = await openAndClose(false)
    await waitFor(() => {
      expect(document.activeElement).toBe(opener)
    })
  })

  // The page's own way back then has a free focus to take (`MowlSignIn`).
  it('takes no focus when that has gone meanwhile', async () => {
    render(<Opened goes />)
    await openAndClose(true)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(document.activeElement).toBe(document.body)
  })
})
