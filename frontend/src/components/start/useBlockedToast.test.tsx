import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouterProvider } from '../../router/Router'
import { Toaster, toast } from '../ui/toast'
import type { SpotifyGate } from './spotifyGate'
import { useBlockedToast } from './useBlockedToast'

// Issue #1578 (acceptance criterion 3): a disabled "Design my class" says why in a toast that links
// the fix, for each reason, and the toast goes away when the reason does.

function Probe({ gate }: { gate: SpotifyGate | null }) {
  useBlockedToast(gate)
  return null
}

function view(gate: SpotifyGate | null) {
  const tree = (g: SpotifyGate | null) => (
    <RouterProvider initialLocation={{ pathname: '/en/classes/new', search: '' }}>
      <Probe gate={g} />
      <Toaster />
    </RouterProvider>
  )
  const rendered = render(tree(gate))
  return { ...rendered, set: (g: SpotifyGate | null) => rendered.rerender(tree(g)) }
}

afterEach(() => {
  act(() => {
    toast.dismiss('design-blocked')
  })
  vi.useRealTimers()
})

describe('the blocked Design toast', () => {
  it.each([
    ['connect', /waiting for Spotify/, 'Connect Spotify'],
    ['consent', /allow the working playlist/, 'Open the Spotify settings'],
  ] as const)('says why for %s and links the fix', (need, text, link) => {
    view({ need, blocking: true })
    expect(screen.getByTestId('toast')).toHaveTextContent(text)
    fireEvent.click(screen.getByRole('button', { name: link }))
    expect(window.location.pathname).toBe('/en/account/spotify')
    expect(screen.queryByTestId('toast')).toBeNull() // the fix was taken: it closes
  })

  it('says why for unavailable, with nothing to connect', () => {
    view({ need: 'unavailable', blocking: true })
    expect(screen.getByTestId('toast')).toHaveTextContent('Choosing songs is not available on your account')
    expect(screen.queryByRole('button', { name: /Spotify/ })).toBeNull()
  })

  it('goes away when the gate clears, and comes back for a new reason, never stacked', () => {
    const { set } = view({ need: 'connect', blocking: true })
    expect(screen.getAllByTestId('toast')).toHaveLength(1)
    set(null)
    expect(screen.queryByTestId('toast')).toBeNull()
    set({ need: 'consent', blocking: true })
    set({ need: 'connect', blocking: true })
    expect(screen.getAllByTestId('toast')).toHaveLength(1)
    expect(screen.getByTestId('toast')).toHaveTextContent(/waiting for Spotify/)
  })

  it('says nothing for a gate that does not block, and closes when the page does', () => {
    const { set, unmount } = view({ need: 'connect', blocking: false })
    expect(screen.queryByTestId('toast')).toBeNull()
    set({ need: 'connect', blocking: true })
    expect(screen.getByTestId('toast')).toBeInTheDocument()
    unmount()
    render(<Toaster />)
    expect(screen.queryByTestId('toast')).toBeNull()
  })

  it('closes on its own after a while and on Close', () => {
    vi.useFakeTimers()
    view({ need: 'connect', blocking: true })
    act(() => {
      vi.advanceTimersByTime(12_000)
    })
    expect(screen.queryByTestId('toast')).toBeNull()
    act(() => {
      toast('Hello', { id: 'other' })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('toast')).toBeNull()
  })
})
