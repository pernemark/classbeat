import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SIGNED_IN, fakeApi } from '../../test/fakeApi'
import { installPasskeys, uninstallPasskeys } from '../../test/passkeyMock'
import { renderAt } from '../../test/render'

// #1688: what takes away a way to sign in, or the old recovery codes, is asked about before it is sent.

afterEach(() => {
  cleanup()
  uninstallPasskeys()
})

const WORK = { id: 'p1', label: 'Work laptop', transports: ['internal'], synced: false, created_at: '2026-10-01T10:00:00Z', last_used_at: null }
const ROUTES = {
  'GET /api/auth/session': { ...SIGNED_IN, passkeys: true },
  'GET /api/auth/identities': { identities: [{ id: 'i1', provider: 'google', created_at: '2026-01-01T00:00:00Z' }], has_password: true, available: ['google'] },
  'GET /api/auth/mfa': { totp_enabled: true, recovery_codes_left: 10 },
  'GET /api/auth/sessions': [],
  'GET /api/auth/passkeys': { passkeys: [WORK], enabled: true, max: 10 },
}

describe('a confirmation before what cannot be taken back', () => {
  it.each([
    {
      opens: 'Remove Work laptop',
      title: 'Remove the passkey Work laptop',
      warning: 'You can no longer sign in with it.',
      yes: 'Remove Work laptop',
      method: 'DELETE',
      path: '/api/auth/passkeys/p1',
    },
    {
      opens: 'Unlink Google',
      title: 'Unlink Google',
      warning: 'You can no longer sign in with Google.',
      yes: 'Unlink Google',
      method: 'DELETE',
      path: '/api/auth/identities/i1',
    },
    {
      opens: 'New recovery codes',
      title: 'New recovery codes',
      warning: 'Your old recovery codes stop working at once.',
      yes: 'Make new recovery codes',
      method: 'POST',
      path: '/api/auth/mfa/recovery-codes',
    },
  ])('$opens sends nothing until it is confirmed', async ({ opens, title, warning, yes, method, path }) => {
    installPasskeys()
    const api = fakeApi({
      ...ROUTES,
      [`${method} ${path}`]: method === 'POST' ? { recovery_codes: ['aaaa-1111'] } : new Response(null, { status: 204 }),
    })
    renderAt('/account#security')
    const trigger = await screen.findByRole('button', { name: opens })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: title })
    expect(within(dialog).getByText(warning)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(trigger).toHaveFocus()
    })
    expect(api.to(method, path)).toHaveLength(0)

    fireEvent.click(trigger)
    fireEvent.click(within(await screen.findByRole('dialog', { name: title })).getByRole('button', { name: yes }))
    await waitFor(() => {
      expect(api.to(method, path)).toHaveLength(1)
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
