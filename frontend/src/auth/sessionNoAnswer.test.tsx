import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { App } from '../App'
import { SIGNED_IN, fakeApi, json, reason, type Handler } from '../test/fakeApi'

// The first session read (#1649): no answer and a failure say so with a retry, and neither counts as
// "signed out" or shows anything that needs a session.

const NO_ANSWER = 'We stopped waiting for the server. It is safe to try again.'
const UNREACHABLE = 'This could not be loaded.'
const never: Handler = () => new Promise(() => undefined)

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function open(url: string) {
  window.history.replaceState(null, '', url)
  render(<App />)
  await act(async () => {
    await vi.dynamicImportSettled()
  })
  await pass(0)
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const PAGES = [
  { name: 'account', url: '/en/account' },
  { name: 'an unprefixed account address', url: '/account' },
  { name: 'e-mail change', url: '/en/email-change#token=t' },
  { name: 'player consent', url: '/en/player-consent?r=11111111-1111-4111-8111-111111111111' },
]

describe.each(PAGES)('$name, while the session cannot be read', ({ url }) => {
  it.each([
    { name: 'no answer', answer: never, text: NO_ANSWER },
    { name: 'a failed read', answer: () => reason(500, 'internal'), text: UNREACHABLE },
  ])('$name: says so, offers a retry and claims nothing about a sign-in', async ({ answer, text }) => {
    const api = fakeApi({ 'GET /api/auth/session': answer })
    await open(url)
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByRole('alert')).toHaveTextContent(text)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByText('Loading')).toBeNull()
    const main = document.getElementById('main-content')!
    // Neither "you are signed out" nor a way to sign in: nobody knows yet.
    expect(main).not.toHaveTextContent(/signed out|Sign in to continue/i)
    expect(screen.queryByRole('link', { name: /^Sign in$/, hidden: false })?.closest('main') ?? null).toBeNull()
    expect(screen.queryByRole('button', { name: /Allow|Confirm|Sign out/ })).toBeNull()
    expect(api.calls.every((call) => call.path === '/api/auth/session' || call.path === '/api/settings/public')).toBe(true)
  })
})

describe('the retry of the session read', () => {
  it('reads once, keeps the message box, and shows the signed-in page when it answers', async () => {
    let signedIn = false
    const api = fakeApi({
      'GET /api/auth/session': () => (signedIn ? SIGNED_IN : new Promise(() => undefined)),
      'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
      'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
      'GET /api/auth/sessions': [],
    })
    await open('/en/account#security')
    await pass(ANSWER_TIMEOUT_MS * 3)
    expect(api.to('GET', '/api/auth/session')).toHaveLength(1)
    signedIn = true
    const button = screen.getByRole('button', { name: 'Try again' })
    button.focus()
    fireEvent.click(button)
    await act(async () => {
      await vi.dynamicImportSettled()
    })
    await pass(10)
    expect(api.to('GET', '/api/auth/session')).toHaveLength(2)
    expect(screen.queryByTestId('read-failed')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Sign-in methods' })).toBeInTheDocument()
    // The focus was on the button that went away: it stays in the page, not on the body.
    expect(document.activeElement).not.toBe(document.body)
  })

  it('ignores the answer that comes after the deadline: it never replaces a newer one', async () => {
    let first!: (value: Response) => void
    let reads = 0
    fakeApi({
      'GET /api/auth/session': () => {
        reads += 1
        if (reads > 1) return reason(500, 'internal')
        return new Promise<Response>((resolve) => {
          first = resolve
        })
      },
    })
    await open('/en/account')
    await pass(ANSWER_TIMEOUT_MS)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await pass(0)
    await act(async () => {
      first(json(SIGNED_IN))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByRole('alert')).toHaveTextContent(UNREACHABLE)
    expect(screen.queryByRole('button', { name: /Sign out/ })).toBeNull()
  })
})
