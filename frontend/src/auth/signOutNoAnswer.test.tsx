import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { en } from '../i18n/en'
import { SIGNED_IN, reason, type Handler } from '../test/fakeApi'
import { later, lost, mount, never, open, pass, press, settle } from '../test/openApp'
import { SessionProvider, useSession } from './SessionContext'
import { useSignOutFlow } from './useSignOut'

// #1650, AC4: signing out with no answer never says, or looks like, "signed out" until the session says so.

const ANON = { authenticated: false, csrf_token: 'a' }
const WAYS = [
  { button: 'Sign out', path: '/api/auth/logout', tab: 'data', all: false },
  { button: 'Sign out everywhere', path: '/api/auth/logout-all', tab: 'security', all: true },
]

/** What the session read answers: the test changes it. */
let session: Handler | object

async function show(routes: Record<string, Handler | object>, tab: string) {
  const api = await open(`/en/account#${tab}`, {
    'GET /api/auth/session': (body: unknown, headers: Headers) => (typeof session === 'function' ? (session as Handler)(body, headers) : session),
    'GET /api/auth/oauth/providers': { providers: [] },
    'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
    'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
    'GET /api/auth/sessions': { sessions: [] },
    'GET /api/auth/passkeys': { passkeys: [], enabled: false, max: 10 },
    ...routes,
  })
  return { sent: (path: string) => api.to('POST', path).length }
}
const here = () => window.location.pathname
const box = () => screen.getByTestId('unknown-outcome')
const alert = () => within(box()).getByRole('alert')

/** The page's own button; the notice may have one of the same name. */
async function ask(name: string) {
  fireEvent.click(screen.getAllByRole('button', { name }).at(-1) as HTMLElement)
  await settle()
}
function expectSignedInPage() {
  expect(here()).toBe('/en/account')
  expect(screen.getByRole('button', { name: 'ann@example.test' })).toBeInTheDocument()
}

beforeEach(() => {
  vi.useFakeTimers()
  session = SIGNED_IN
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe.each(WAYS)('$button with no answer', ({ button, path, tab, all }) => {
  it('waits, then says that the user is still signed in and what to do on a shared computer', async () => {
    const { sent } = await show({ [`POST ${path}`]: never }, tab)
    await ask(button)
    await ask(button)
    await pass(ANSWER_TIMEOUT_MS - 1000)
    expect(sent(path)).toBe(1)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expectSignedInPage()
    await pass(1000)
    expect(alert()).toHaveTextContent(`We got no answer, and you are still signed in here. Press ${button} again.`)
    expect(alert()).toHaveTextContent(en['unknown.signOut.shared'])
    expectSignedInPage()
    fireEvent.click(box().querySelector('button') as HTMLElement)
    await settle()
    expect(sent(path)).toBe(2)
  })

  it('claims nothing when the session cannot be read either, and looks again when asked', async () => {
    await show({ [`POST ${path}`]: lost }, tab)
    session = () => reason(500, 'boom')
    await ask(button)
    expect(alert()).toHaveTextContent(/cannot tell whether you are signed out. You may still be signed in here/)
    expect(alert()).toHaveTextContent(en['unknown.signOut.shared'])
    expectSignedInPage()
    session = SIGNED_IN
    await press('Check again')
    expect(alert()).toHaveTextContent('you are still signed in here')
  })

  it('leaves once the session says that it is over', async () => {
    await show({ [`POST ${path}`]: lost }, tab)
    session = ANON
    await ask(button)
    expect(here()).toBe('/en/signin')
    expect(screen.queryByRole('button', { name: 'ann@example.test' })).toBeNull()
    // Only "everywhere" leaves something open: the other devices.
    if (all) expect(alert()).toHaveTextContent(en['unknown.signOut.elsewhere'])
    else expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('leaves when the answer still comes', async () => {
    const answer = later()
    await show({ [`POST ${path}`]: answer.handler }, tab)
    await ask(button)
    await pass(ANSWER_TIMEOUT_MS)
    expectSignedInPage()
    session = ANON
    await answer.give({})
    expect(here()).toBe('/en/signin')
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('a refusal says that it did not work', async () => {
    await show({ [`POST ${path}`]: () => reason(429, 'rate_limited') }, tab)
    await ask(button)
    expect(screen.getByText(en['error.tooMany'] as string)).toHaveAttribute('role', 'alert')
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expectSignedInPage()
  })
})

describe('a sign-out whose answer is late', () => {
  it('keeps its message on another page', async () => {
    await show({ 'POST /api/auth/logout': never, 'GET /api/classes': { classes: [] } }, 'data')
    await ask('Sign out')
    await pass(ANSWER_TIMEOUT_MS)
    fireEvent.click(document.querySelector('a[href="/en/classes"]') as HTMLElement)
    await settle()
    expect(here()).toBe('/en/classes')
    expect(alert()).toHaveTextContent('you are still signed in here')
  })

  it('does not sign out the next person, whose sign-in drops it', async () => {
    const answer = later()
    await show({
      'POST /api/auth/logout-all': answer.handler,
      'POST /api/auth/login': () => {
        session = { ...SIGNED_IN, user: { id: 'u2', email: 'bo@example.test', role: 'user' }, session: { ...SIGNED_IN.session, id: 's2' } }
        return { id: 'u2', email: 'bo@example.test', role: 'user' }
      },
    }, 'security')
    await ask('Sign out everywhere')
    session = ANON
    await pass(ANSWER_TIMEOUT_MS)
    expect(here()).toBe('/en/signin')
    expect(alert()).toHaveTextContent(en['unknown.signOut.elsewhere'])
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bo@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse battery' } })
    await press('Sign in')
    expect(here()).toBe('/en/account')
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await answer.give({})
    expect(here()).toBe('/en/account')
    expect(screen.getByRole('button', { name: 'bo@example.test' })).toBeInTheDocument()
  })

  it('says nothing about the other devices once somebody has signed in, not even when that session ends', async () => {
    let flow!: ReturnType<typeof useSignOutFlow>
    let known!: ReturnType<typeof useSession>
    function Probe() {
      flow = useSignOutFlow()
      known = useSession()
      return null
    }
    const read = async (next: object) => {
      session = next
      await act(async () => {
        await known.refresh()
      })
    }
    await mount(<SessionProvider><Probe /></SessionProvider>, { 'GET /api/auth/session': () => session, 'POST /api/auth/logout-all': lost })
    session = ANON
    act(() => {
      flow.signOut(true)
    })
    await settle()
    expect(flow.verdict).toBe('elsewhere')
    await read({ ...SIGNED_IN, session: { ...SIGNED_IN.session, id: 's2' } })
    expect(flow.verdict).toBeNull()
    await read(ANON)
    expect(flow.verdict).toBeNull()
  })
})
