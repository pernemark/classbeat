import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { sessionWrite } from '../api/sessionWrites'
import { en } from '../i18n/en'
import { SIGNED_IN, reason, type Handler } from '../test/fakeApi'
import { firstThen, later, lost, mount, never, open, pass, press, settle } from '../test/openApp'
import { useRouter } from '../router/Router'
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
afterEach(async () => {
  cleanup()
  await sessionWrite('in', () => Promise.resolve()) // drops what a test left open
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

it('a sign-out that worked, after which a dropped sign-in turns out to have too, says so on the page', async () => {
  await show({ 'POST /api/auth/logout': {} }, 'data')
  void sessionWrite('in', () => new Promise(() => undefined)).catch(() => undefined)
  session = { ...SIGNED_IN, session: { ...SIGNED_IN.session, id: 's2' } }
  await ask('Sign out')
  expect(alert()).toHaveTextContent('This browser is signed in again, as ann@example.test: an earlier sign-in or security check went through after all. Press Sign out again.')
  expect(alert()).toHaveTextContent(en['unknown.signOut.shared'])
  expect(box().querySelector('button')).toBeEnabled()
})

describe('two sign-outs, the first of them answered late', () => {
  const OUT = 'POST /api/auth/logout'
  const ALL = 'POST /api/auth/logout-all'
  let flow!: ReturnType<typeof useSignOutFlow>
  let known!: ReturnType<typeof useSession>
  let at!: ReturnType<typeof useRouter>
  function Probe() {
    flow = useSignOutFlow()
    known = useSession()
    at = useRouter()
    return null
  }
  const mountFlow = (routes: Record<string, Handler | object>) =>
    mount(<SessionProvider><Probe /></SessionProvider>, {
      'GET /api/auth/session': (body: unknown, headers: Headers) => (typeof session === 'function' ? (session as Handler)(body, headers) : session),
      ...routes,
    })
  const signOut = async (all: boolean) => {
    act(() => {
      flow.signOut(all)
    })
    await settle()
  }
  const signedOut = () => {
    expect(at.path).toBe('/signin')
    expect(known.session?.user).toBeNull()
  }

  it.each([
    ['the session cannot be read', () => reason(500, 'boom')],
    ['the session says so too', ANON],
  ])('the 200 of the first counts while the second waits: %s', async (_, after) => {
    const first = later()
    await mountFlow({ [OUT]: firstThen(first.handler, never) })
    await signOut(false)
    await pass(ANSWER_TIMEOUT_MS)
    await signOut(false)
    expect(flow.busy).toBe(true)
    session = after
    await first.give({})
    signedOut()
    await pass(ANSWER_TIMEOUT_MS) // the second gets no answer: nothing more to say
    signedOut()
    expect(flow.verdict).toBeNull()
  })

  it('the 200 of the first counts after the second is without an answer too', async () => {
    const first = later()
    await mountFlow({ [OUT]: firstThen(first.handler, never) })
    await signOut(false)
    await pass(ANSWER_TIMEOUT_MS)
    await signOut(false)
    await pass(ANSWER_TIMEOUT_MS)
    expect(flow.verdict).toBe('in')
    session = () => reason(500, 'boom')
    await first.give({})
    signedOut()
    expect(flow.verdict).toBeNull()
  })

  it.each([['late', never], ['refused', () => reason(401, 'not_authenticated')]])(
    'a plain one that worked says nothing about "everywhere": %s',
    async (_, second) => {
      const first = later()
      const all = later()
      await mountFlow({ [OUT]: first.handler, [ALL]: second === never ? never : all.handler })
      await signOut(false)
      await pass(ANSWER_TIMEOUT_MS)
      await signOut(true)
      session = ANON
      await first.give({})
      signedOut()
      expect(flow.verdict).toBeNull() // the second is still open
      if (second === never) await pass(ANSWER_TIMEOUT_MS)
      else await all.give((second as () => unknown)())
      expect(flow.verdict).toBe('elsewhere')
    },
  )

  it('an "everywhere" that worked leaves nothing open for the plain one after it', async () => {
    const first = later()
    await mountFlow({ [ALL]: first.handler, [OUT]: never })
    await signOut(true)
    await pass(ANSWER_TIMEOUT_MS)
    await signOut(false)
    session = ANON
    await first.give({})
    await pass(ANSWER_TIMEOUT_MS)
    signedOut()
    expect(flow.verdict).toBeNull()
  })

  it('does not count, and leaves nothing, when someone has signed in since', async () => {
    const first = later()
    await mountFlow({ [OUT]: firstThen(first.handler, never) })
    await signOut(false)
    await pass(ANSWER_TIMEOUT_MS)
    await signOut(false)
    await sessionWrite('in', () => Promise.resolve())
    await first.give({})
    expect(at.path).not.toBe('/signin')
    expect(known.session?.user?.email).toBe('ann@example.test')
  })

  it('a look that is still open says nothing about someone who has signed in since', async () => {
    await mountFlow({ [OUT]: lost })
    const read = later()
    session = read.handler
    await signOut(false)
    await sessionWrite('in', () => Promise.resolve())
    await read.give(ANON)
    expect(at.path).not.toBe('/signin')
    expect(flow.verdict).toBeNull()
  })

  it('says who is signed in when the sign-in it dropped went through after all', async () => {
    await mountFlow({ [OUT]: {} })
    void sessionWrite('in', () => new Promise(() => undefined)).catch(() => undefined)
    session = { ...SIGNED_IN, user: { id: 'u2', email: 'bo@example.test', role: 'user' }, session: { ...SIGNED_IN.session, id: 's2' } }
    await signOut(false)
    expect(flow.verdict).toBe('again')
    expect(flow.email).toBe('bo@example.test')
  })

  it('says that the browser is signed in when neither it nor the sign-in it dropped was answered', async () => {
    await mountFlow({ [OUT]: lost })
    void sessionWrite('in', () => new Promise(() => undefined)).catch(() => undefined)
    session = { ...SIGNED_IN, session: { ...SIGNED_IN.session, id: 's2' } }
    await signOut(false)
    expect(flow.verdict).toBe('in')
    expect(at.path).not.toBe('/signin')
  })

  it('shows a refusal although the sign-in it dropped changed the session', async () => {
    await mountFlow({ [OUT]: () => reason(429, 'rate_limited') })
    void sessionWrite('in', () => new Promise(() => undefined)).catch(() => undefined)
    session = { ...SIGNED_IN, session: { ...SIGNED_IN.session, id: 's2' } }
    await signOut(false)
    expect(known.session?.session?.id).toBe('s2')
    expect(flow.error).toBe(en['error.tooMany'])
  })
})
