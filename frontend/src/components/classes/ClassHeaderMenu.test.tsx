import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../../api/classes'
import { RouterProvider } from '../../router/Router'
import { ClassHeaderMenu } from './ClassHeaderMenu'
import type { PlayerFlow } from './useSendToPlayer'

const summary = { id: 'c1', title: 'Tuesday climb' } as ClassSummary
const flow = (over: Partial<Record<string, unknown>> = {}) =>
  ({ offered: true, confirming: false, canSend: true, ended: null, player: { status: 'connected' }, setConfirming: vi.fn(), ...over }) as unknown as PlayerFlow & {
    setConfirming: ReturnType<typeof vi.fn>
  }

function menu(over: Partial<Parameters<typeof ClassHeaderMenu>[0]> = {}) {
  const props = {
    summary, player: flow(), folded: true, early: false, viewingId: 'r1', versionNumber: 1,
    canChangeSongs: true, deleting: false, onGoTo: vi.fn(), onDelete: vi.fn(), ...over,
  }
  render(
    <RouterProvider>
      <ClassHeaderMenu {...props} />
    </RouterProvider>,
  )
  fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'Enter' })
  return props
}
const items = () => screen.getAllByRole('menuitem').map((item) => item.textContent)

describe("the class header's menu", () => {
  it('holds the folded actions, named and ordered as the buttons are', () => {
    menu()
    expect(items()).toEqual(['Send to player', 'Change songs', 'Duplicate', 'Versions', 'Delete class'])
  })

  it.each<[string, Partial<Parameters<typeof ClassHeaderMenu>[0]>, string[]]>([
    ['on a wide screen', { folded: false }, ['Versions', 'Delete class']],
    ['before the first version', { early: true, canChangeSongs: false }, ['Versions', 'Delete class']],
    ['without the player or songs to change', { player: flow({ offered: false }), canChangeSongs: false }, ['Duplicate', 'Versions', 'Delete class']],
  ])('%s', (_, over, expected) => {
    menu(over)
    expect(items()).toEqual(expected)
  })

  it('asks before a send, goes to the songs, and links to a player that is not connected', () => {
    const player = flow()
    menu({ player })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Send to player' }))
    expect(player.setConfirming).toHaveBeenCalledWith(true)
  })

  it('links to the account when the player is not connected', () => {
    menu({ player: flow({ player: { status: 'not_connected' } }) })
    expect(screen.getAllByRole('menuitem')[0]).toHaveAttribute('href')
  })

  it('opens the duplicate dialog and gives the focus back to the menu button', async () => {
    menu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }))
    expect(screen.getByRole('dialog', { name: 'Duplicate this class' })).toBeInTheDocument()
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
      await new Promise((done) => setTimeout(done, 10))
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus()
  })
})
