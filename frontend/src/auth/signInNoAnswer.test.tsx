import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { en } from '../i18n/en'
import { SIGNED_IN, reason, type Handler } from '../test/fakeApi'
import { firstThen, later, lost, never, open, pass, press, settle } from '../test/openApp'
import { REQUEST_OPTIONS, credential, installPasskeys, uninstallPasskeys } from '../test/passkeyMock'
import { setPhoneSignIn } from './phoneSignIn'

// #1650: a sign-in with no answer. The session is read before anything is offered, and the words are the
// same for every address: what differs is only whether this browser is signed in now.

const goToProvider = vi.hoisted(() => vi.fn())
vi.mock('../lib/navigation', () => ({ goToProvider }))

const NOT = en['unknown.signIn.not']
const LOGIN = 'POST /api/auth/login'
const FINISH = 'POST /api/auth/passkeys/signin/finish'
const ANN = { id: 'u1', email: 'ann@example.test', role: 'user' }
const BO = { ...SIGNED_IN, user: { id: 'u2', email: 'bo@example.test', role: 'user' }, session: { ...SIGNED_IN.session, id: 's2' } }
const READ = "The server did not answer in time. Try again."

/** What the session read answers: the test changes it. */
let session: Handler | object
const anon = { authenticated: false, csrf_token: 'a', passkeys: true }

async function show(routes: Record<string, Handler | object>, url = '/en/signin') {
  const api = await open(url, {
    'GET /api/auth/session': (body: unknown, headers: Headers) => (typeof session === 'function' ? (session as Handler)(body, headers) : session),
    'GET /api/auth/oauth/providers': { providers: ['google'] },
    'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
    'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
    'GET /api/auth/sessions': { sessions: [] },
    'GET /api/auth/passkeys': { passkeys: [], enabled: true, max: 10 },
    'POST /api/auth/passkeys/signin/start': { publicKey: REQUEST_OPTIONS },
    ...routes,
  })
  return { sent: (path = '/api/auth/login') => api.to('POST', path).length }
}
function fill(email = 'ann@example.test') {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse battery' } })
}
const submit = () => press('Sign in')

beforeEach(() => {
  vi.useFakeTimers()
  session = anon
  goToProvider.mockReset()
})
afterEach(() => {
  cleanup()
  uninstallPasskeys()
  setPhoneSignIn(false)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a password sign-in with no answer', () => {
  it('says so after the deadline, once the session shows that nobody is signed in', async () => {
    const { sent } = await show({ [LOGIN]: never })
    fill()
    await submit()
    fireEvent.submit(screen.getByLabelText('Email').closest('form')!)
    await pass(ANSWER_TIMEOUT_MS - 1000)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled()
    expect(sent()).toBe(1)
    await pass(1000)
    expect(screen.getByRole('alert')).toHaveTextContent(NOT)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('offers nothing while it is still looking', async () => {
    await show({ [LOGIN]: lost })
    fill()
    session = never
    await submit()
    expect(within(screen.getByTestId('unknown-outcome')).getByRole('status')).toHaveTextContent(en['unknown.signIn.checking'])
    for (const name of ['Sign in', 'Continue with Google']) expect(screen.getByRole('button', { name })).toBeDisabled()
  })

  it('goes on as signed in when the session says so', async () => {
    await show({ [LOGIN]: lost })
    fill()
    session = SIGNED_IN
    await submit()
    expect(window.location.pathname).toBe('/en/account')
    expect(screen.getByTestId('account-email')).toHaveTextContent('ann@example.test')
  })

  it('offers only another look while the session cannot be read either', async () => {
    const { sent } = await show({ [LOGIN]: lost })
    fill()
    session = () => reason(500, 'boom')
    await submit()
    expect(screen.getByRole('alert')).toHaveTextContent(/we cannot tell whether you are signed in/)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled()
    session = anon
    await press('Check again')
    expect(screen.getByRole('alert')).toHaveTextContent(NOT)
    await submit()
    expect(sent()).toBe(2)
  })

  it('uses an answer that still comes', async () => {
    const answer = later()
    await show({ [LOGIN]: answer.handler })
    fill()
    await submit()
    await pass(ANSWER_TIMEOUT_MS)
    session = SIGNED_IN
    await answer.give(ANN)
    expect(window.location.pathname).toBe('/en/account')
  })

  it('a late refusal says why, in place of the unknown outcome', async () => {
    const answer = later()
    await show({ [LOGIN]: answer.handler })
    fill()
    await submit()
    await pass(ANSWER_TIMEOUT_MS)
    await answer.give(reason(401, 'invalid_credentials'))
    expect(screen.getByRole('alert')).toHaveTextContent(en['error.reason.invalid_credentials'])
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('says the same whatever the address was', async () => {
    const texts: (string | null)[] = []
    for (const email of ['ann@example.test', 'nobody@example.test']) {
      await show({ [LOGIN]: never })
      fill(email)
      await submit()
      await pass(ANSWER_TIMEOUT_MS)
      texts.push(screen.getByTestId('unknown-outcome').textContent)
      cleanup()
    }
    expect(texts[0]).toBe(texts[1])
    expect(texts[0]).not.toContain('@')
  })

  it('a late sign-in as A never replaces the one as B: its request was dropped', async () => {
    const answers = later()
    const signals: (AbortSignal | null | undefined)[] = []
    await show({ [LOGIN]: answers.handler })
    const plain = globalThis.fetch
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      if (input === '/api/auth/login') signals.push(init?.signal)
      return plain(input, init)
    })
    fill('ann@example.test')
    await submit()
    await pass(ANSWER_TIMEOUT_MS)
    fill('bo@example.test')
    await submit()
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, false]) // the browser drops its cookie too
    session = BO
    await answers.give({ id: 'u2', email: 'bo@example.test', role: 'user' }, 1)
    expect(screen.getByTestId('account-email')).toHaveTextContent('bo@example.test')
    await answers.give(ANN, 0)
    expect(screen.getByTestId('account-email')).toHaveTextContent('bo@example.test')
  })

  it('a session that was there before is not taken for the new sign-in', async () => {
    session = SIGNED_IN
    await show({ [LOGIN]: lost })
    fill('bo@example.test')
    await submit()
    expect(screen.getByRole('alert')).toHaveTextContent(NOT)
  })

  it('sends a new captcha token with the second try', async () => {
    session = { ...anon, captcha: { fake: true } }
    const api = await open('/en/signin', {
      'GET /api/auth/session': session,
      'GET /api/auth/oauth/providers': { providers: [] },
      [LOGIN]: never,
    })
    fill()
    fireEvent.click(screen.getByTestId('captcha-fake'))
    await submit()
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled() // the check runs again first
    fireEvent.click(screen.getByTestId('captcha-fake'))
    await submit()
    const tokens = api.to('POST', '/api/auth/login').map((call) => (call.body as { captcha_token: string }).captcha_token)
    expect(tokens).toHaveLength(2)
    expect(new Set(tokens).size).toBe(2)
  })
})

describe('a provider sign-in with no answer', () => {
  it('is given up at the deadline, says so and can be tried again', async () => {
    const start = 'POST /api/auth/oauth/google/start'
    const { sent } = await show({ [start]: firstThen(never, { authorization_url: 'https://accounts.example/x' }) })
    await press('Continue with Google')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled()
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByRole('alert')).toHaveTextContent(READ)
    await press('Continue with Google')
    expect(sent('/api/auth/oauth/google/start')).toBe(2)
    expect(goToProvider).toHaveBeenCalledExactlyOnceWith('https://accounts.example/x')
  })
})

describe('a passkey sign-in with no answer', () => {
  it('gives the user as long as they need in the browser\u2019s own prompt', async () => {
    const browser = installPasskeys()
    let choose!: (value: unknown) => void
    browser.get.mockImplementation(() => new Promise((resolve) => { choose = resolve }))
    const { sent } = await show({ [FINISH]: () => { session = SIGNED_IN; return ANN } })
    await press('Use a passkey')
    await pass(3 * ANSWER_TIMEOUT_MS)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await act(async () => { choose(credential()); await Promise.resolve() })
    await settle()
    expect(sent('/api/auth/passkeys/signin/finish')).toBe(1)
    expect(window.location.pathname).toBe('/en/account')
  })

  it('gives up a start with no answer: only a challenge was stored', async () => {
    installPasskeys()
    const { sent } = await show({ 'POST /api/auth/passkeys/signin/start': never, [FINISH]: never })
    await press('Use a passkey')
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByRole('alert')).toHaveTextContent(READ)
    expect(screen.getByRole('button', { name: 'Use a passkey' })).toBeEnabled()
    expect(sent('/api/auth/passkeys/signin/finish')).toBe(0)
  })

  it('looks at the session, and another try is a new ceremony with a new challenge', async () => {
    installPasskeys()
    const { sent } = await show({ [FINISH]: never })
    await press('Use a passkey')
    expect(screen.getByRole('button', { name: 'Use a passkey' })).toBeDisabled()
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByRole('alert')).toHaveTextContent(NOT)
    await press('Use a passkey')
    expect(sent('/api/auth/passkeys/signin/start')).toBe(2)
    expect(sent('/api/auth/passkeys/signin/finish')).toBe(2)
  })

  it('keeps the phone notice when only the session tells that it went through', async () => {
    installPasskeys({ result: credential('cross-platform') })
    await show({ [FINISH]: () => { session = SIGNED_IN; return Promise.reject(new TypeError('Failed to fetch')) } })
    await press('Use a passkey')
    expect(window.location.pathname).toBe('/en/account')
    expect(screen.getByText(/Signed in with your phone or security key/)).toBeInTheDocument()
  })
})
