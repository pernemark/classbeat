import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../../api/classes'
import { RouterProvider } from '../../router/Router'
import { ClassHeader } from './ClassHeader'
import type { SaveFlow } from './useSaveFlow'
import type { PlayerFlow } from './useSendToPlayer'

/** A window whose width can change: narrow or wide, as `useNarrow` asks. */
function windowOf(narrow: boolean) {
  const listeners = new Set<() => void>()
  const state = { narrow }
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query.includes('max-width') && state.narrow
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }))
  return (next: boolean) => {
    act(() => {
      state.narrow = next
      listeners.forEach((listener) => {
        listener()
      })
    })
  }
}
afterEach(() => {
  vi.unstubAllGlobals()
})

const summary = {
  id: 'c1', title: 'Tuesday climb', sport: 'cycling', soundless: false, openJob: null, currentRevisionNumber: 1, saved: { count: 0 }, player: null,
} as unknown as ClassSummary
const flow = {
  mode: null, canWrite: true, again: null, hasSaved: false, showUpdate: false, stateLine: 'Not saved to MOWL yet.', detached: false, upToDate: false,
  current: 'r1', decision: null, finished: null, action: { error: null, upgrade: false, busy: false, asked: { button: '', unknown: 'unknown.start' }, unknown: false, earlier: null }, lost: false, run: null, busy: false,
  writing: false, savedId: null, summary, number: 1,
} as unknown as SaveFlow
const player = { offered: false, showsState: false, active: false, confirming: false } as unknown as PlayerFlow
const none = () => undefined

function header() {
  render(
    <RouterProvider>
      <ClassHeader summary={summary} flow={flow} player={player} viewingId="r1" versionNumber={1} canChangeSongs={false} deleting={false} onGoTo={none} onDelete={none} />
    </RouterProvider>,
  )
}
const openFromButton = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate Tuesday climb' }))
}
const openFromMenu = () => {
  fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }))
}
/** Radix lets go of the focus in a timer. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 10)))
const close = async () => {
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  await settle()
}

describe('the duplicate dialog of the class header', () => {
  it.each<[string, boolean, () => void]>([
    ['its button, and the window narrows', false, openFromButton],
    ['the menu, and the window widens', true, openFromMenu],
  ])('stays open with the typed name when opened from %s', async (_, narrow, open) => {
    const resize = windowOf(narrow)
    header()
    open()
    await settle()
    fireEvent.change(screen.getByLabelText('Name of the copy'), { target: { value: 'Thursday climb' } })
    resize(!narrow)
    resize(narrow)
    resize(!narrow)
    expect(screen.getByRole('dialog', { name: 'Duplicate this class' })).toBeInTheDocument()
    expect(screen.getByLabelText('Name of the copy')).toHaveValue('Thursday climb')
    await close()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each<[string, boolean, () => void, string]>([
    ['the button', false, openFromButton, 'Duplicate Tuesday climb'],
    ['the menu', true, openFromMenu, 'More actions'],
  ])('gives the focus back to %s', async (_, narrow, open, name) => {
    windowOf(narrow)
    header()
    open()
    await settle()
    await close()
    expect(screen.getByRole('button', { name })).toHaveFocus()
  })

  it('tells a screen reader that the button opens a dialog, and when it is open', async () => {
    windowOf(false)
    header()
    const button = screen.getByRole('button', { name: 'Duplicate Tuesday climb' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    openFromButton()
    await settle()
    expect(button).toHaveAttribute('aria-expanded', 'true')
  })
})
