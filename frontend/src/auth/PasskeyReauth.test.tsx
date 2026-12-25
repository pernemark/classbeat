import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { SIGNED_IN, fakeApi, reason } from '../test/fakeApi'
import { REQUEST_OPTIONS, credential, installPasskeys, uninstallPasskeys } from '../test/passkeyMock'
import { RouterProvider } from '../router/Router'
import { GuardProvider } from './GuardProvider'
import { useGuard } from './prompts'
import { SessionProvider } from './SessionContext'

afterEach(() => {
  vi.useRealTimers()
  uninstallPasskeys()
})

function Runner({ grant, reason }: { grant: { ok: boolean }; reason: string }) {
  const guard = useGuard()
  return (
    <button
      type="button"
      onClick={() => {
        guard({ text: 'export.button' }, () => (grant.ok ? Promise.resolve('x') : Promise.reject(new ApiError(403, reason, null, undefined)))).catch(
          () => undefined,
        )
      }}
    >
      go
    </button>
  )
}

function routes(extra: { flag: boolean; passkeys: unknown[]; grant: { ok: boolean } }, finish?: () => unknown) {
  return fakeApi({
    'GET /api/auth/session': { ...SIGNED_IN, passkeys: extra.flag },
    'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
    'GET /api/auth/passkeys': { passkeys: extra.passkeys, enabled: extra.flag, max: 10 },
    'POST /api/auth/passkeys/reauth/start': { publicKey: REQUEST_OPTIONS },
    'POST /api/auth/passkeys/reauth/finish': finish ?? (() => {
      extra.grant.ok = true
      return { status: 'ok' }
    }),
  })
}

function open(grant: { ok: boolean }, reason = 'reauth_required') {
  render(
    <SessionProvider>
      <RouterProvider initialLocation={{ pathname: '/en', search: '' }}>
        <GuardProvider>
          <Runner grant={grant} reason={reason} />
        </GuardProvider>
      </RouterProvider>
    </SessionProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'go' }))
}

const ONE = [{ id: 'p1', label: 'Work', transports: [], synced: false, created_at: '2026-01-01T00:00:00Z', last_used_at: null }]

describe('passkey option in the re-authentication prompt', () => {
  it('confirms with a passkey through reauth/start and reauth/finish', async () => {
    installPasskeys({ result: credential('platform') })
    const grant = { ok: false }
    const api = routes({ flag: true, passkeys: ONE, grant })
    open(grant)
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Download my data with your passkey' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(api.to('POST', '/api/auth/passkeys/reauth/start')).toHaveLength(1)
    expect(api.to('POST', '/api/auth/passkeys/reauth/finish')[0]?.body).toMatchObject({
      credential: { id: 'cred-1' },
    })
  })

  it('listens on when the finish is late: the prompt says so, can be cancelled, and the answer is used', async () => {
    installPasskeys({ result: credential('platform') })
    const grant = { ok: false }
    let answer!: (value: object) => void
    routes({ flag: true, passkeys: ONE, grant }, () => new Promise<object>((resolve) => { answer = resolve }))
    open(grant)
    const button = await screen.findByRole('button', { name: 'Download my data with your passkey' })
    vi.useFakeTimers()
    fireEvent.click(button)
    await act(() => vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS))
    expect(screen.getByText(/^We cannot tell whether that worked/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    grant.ok = true
    answer({ status: 'ok' })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a passkey chosen after the prompt was cancelled is not sent', async () => {
    const fake = installPasskeys({ result: credential('platform') })
    let choose!: (value: unknown) => void
    fake.get.mockImplementation(() => new Promise((resolve) => { choose = resolve }))
    const grant = { ok: false }
    const api = routes({ flag: true, passkeys: ONE, grant })
    open(grant)
    fireEvent.click(await screen.findByRole('button', { name: 'Download my data with your passkey' }))
    await waitFor(() => {
      expect(fake.get).toHaveBeenCalled()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await act(async () => {
      choose(credential('platform'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(api.to('POST', '/api/auth/passkeys/reauth/finish')).toHaveLength(0)
  })

  it('a "busy" may be from after the session was replaced: the prompt offers a reload, not another try', async () => {
    installPasskeys({ result: credential('platform') })
    const grant = { ok: false }
    routes({ flag: true, passkeys: ONE, grant }, () => reason(503, 'busy'))
    open(grant)
    fireEvent.click(await screen.findByRole('button', { name: 'Download my data with your passkey' }))
    expect(await screen.findByText(/^We cannot tell whether that worked/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument()
    expect(screen.queryByText(/try again/i)).toBeNull()
  })

  it.each([
    ['the flag is off', false, ONE, true],
    ['the user has no passkey', true, [], true],
    ['the browser has no WebAuthn', true, ONE, false],
  ])('is not offered when %s', async (_name, flag, passkeys, supported) => {
    if (supported) installPasskeys()
    const grant = { ok: false }
    const api = routes({ flag, passkeys, grant })
    open(grant)
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByLabelText('Current password')
    await waitFor(() => {
      expect(api.to('GET', '/api/auth/identities').length).toBeGreaterThan(0)
    })
    expect(within(dialog).queryByRole('button', { name: 'Download my data with your passkey' })).toBeNull()
  })

  it('the step-up prompt asks for the code and has no passkey button even when one is offered elsewhere', async () => {
    installPasskeys()
    const grant = { ok: false }
    routes({ flag: true, passkeys: ONE, grant })
    open(grant, 'stepup_required')
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByLabelText('Authenticator or recovery code')
    expect(within(dialog).queryByRole('button', { name: 'Download my data with your passkey' })).toBeNull()
  })
})
