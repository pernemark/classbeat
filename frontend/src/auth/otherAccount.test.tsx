import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rememberCsrfToken } from '../api/client'
import { App } from '../App'
import { I18nProvider } from '../i18n/I18n'
import { SIGNED_IN, fakeApi, reason } from '../test/fakeApi'
import { BASE } from '../test/guardLeaving'
import { toast } from '../components/ui/toast'
import { open, settle } from '../test/openApp'

// Two people, one browser (#1708): Ann's page is open when Bo signs in in another tab.

const reloadPage = vi.hoisted(() => vi.fn())
vi.mock('../lib/reloadPage', () => ({ reloadPage }))

const ANN = SIGNED_IN
const BO = {
  ...SIGNED_IN, csrf_token: 'csrf-bo',
  user: { ...SIGNED_IN.user, id: 'u2', email: 'bo@example.test' },
  session: { ...SIGNED_IN.session, id: 's2' },
}
const NOBODY = { authenticated: false, csrf_token: 'csrf-anon', user: null }
const NOTE = /^Another account is now signed in in this browser/
const SECURITY = '/en/account#security'

beforeEach(() => {
  vi.useFakeTimers()
  reloadPage.mockClear()
})
afterEach(() => {
  cleanup()
  toast.dismiss('other-account')
  vi.useRealTimers()
  window.sessionStorage.clear()
})

const press = async (name: string) => {
  fireEvent.click(screen.getAllByRole('button', { name })[0] as HTMLElement)
  await settle()
}
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

/** Ann's security page. `is` says who the browser's cookie belongs to from then on. */
async function annsPage(routes: Record<string, object> = {}) {
  const session = { now: ANN as object }
  const api = await open(SECURITY, {
    ...BASE,
    ...routes,
    'GET /api/auth/session': () => session.now,
    'POST /api/auth/logout': { ok: true },
    'POST /api/auth/password/change': (_: unknown, headers: Headers) =>
      headers.get('X-CSRF-Token') === (session.now as typeof ANN).csrf_token ? { ok: true } : reason(403, 'csrf_token_invalid'),
  })
  const change = async () => {
    type('New password', 'a long enough one')
    type('Repeat the new password', 'a long enough one')
    await press('Save password')
  }
  return { api, change, is: (now: object) => { session.now = now }, changes: () => api.to('POST', '/api/auth/password/change') }
}

describe('a page whose user is not the one signed in any more', () => {
  it.each(['with the token it holds', 'with a new token'])('a change of the account, %s: not made for the other one, and the page is loaded again', async (how) => {
    const { change, is, changes } = await annsPage()
    if (how === 'with a new token') rememberCsrfToken(null)
    is(BO)
    await change()
    expect(reloadPage).toHaveBeenCalledOnce()
    const refused = changes().length // the token it held was Ann's, and the server refused it
    expect(refused).toBe(how === 'with a new token' ? 0 : 1)
    await change()
    expect(changes()).toHaveLength(refused)
    expect(changes().every((call) => call.headers.get('X-CSRF-Token') !== 'csrf-bo')).toBe(true)
  })

  it('does not show the other account around the content of the first one', async () => {
    const { change, is } = await annsPage()
    is(BO)
    await change()
    expect(document.body).not.toHaveTextContent('bo@example.test')
  })

  it('sign out everywhere: signs nobody out, and does not lead away before the page is loaded again', async () => {
    const { api, is } = await annsPage()
    rememberCsrfToken(null)
    is(BO)
    await press('Sign out everywhere')
    expect(api.to('POST', '/api/auth/logout-all')).toHaveLength(0)
    expect(reloadPage).toHaveBeenCalledOnce()
    expect(screen.getByLabelText('New password')).toBeInTheDocument()
  })

  it('a session read without an answer: nothing is sent', async () => {
    const { change, is, changes } = await annsPage()
    is(reason(500, 'boom'))
    await change()
    expect(changes()).toHaveLength(1)
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('sign out still ends the session of this browser', async () => {
    const { api, is } = await annsPage()
    rememberCsrfToken(null)
    is(BO)
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Your data/ }), { button: 0 })
    await settle()
    await press('Sign out')
    expect(api.to('POST', '/api/auth/logout').map((call) => call.headers.get('X-CSRF-Token'))).toEqual(['csrf-bo'])
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it.each([
    ['a renewed session', { ...ANN, csrf_token: 'csrf-new' }],
    ['the same account in a second tab', { ...ANN, csrf_token: 'csrf-new', session: { ...ANN.session, id: 's9' } }],
  ])('%s is not another account', async (_, now) => {
    const { change, is, changes } = await annsPage()
    is(now)
    await change()
    expect(changes().at(-1)?.headers.get('X-CSRF-Token')).toBe('csrf-new')
    expect(reloadPage).not.toHaveBeenCalled()
    expect(screen.queryByText(NOTE)).toBeNull()
  })
})

describe('the page that is loaded for the other account', () => {
  it.each([
    ['en', NOTE],
    ['sv', /^Ett annat konto är nu inloggat/],
    ['da', /^En anden konto er nu logget ind/],
  ])('shows it, and says why in %s, once', async (lang, note) => {
    window.sessionStorage.setItem('classbeat.other-account', 'found')
    fakeApi({ ...BASE, 'GET /api/auth/session': BO })
    window.history.replaceState(null, '', `/${lang}/account`)
    render(<I18nProvider><App /></I18nProvider>)
    await settle()
    expect(screen.getByText(note)).toBeInTheDocument()
    expect(screen.getByTestId('account-email')).toHaveTextContent('bo@example.test')
    expect(window.sessionStorage.getItem('classbeat.other-account')).toBeNull()
  })

  it('says it in the language of the page, also when that one comes later', async () => {
    window.sessionStorage.setItem('classbeat.other-account', 'found')
    fakeApi({ ...BASE, 'GET /api/auth/session': BO })
    window.history.replaceState(null, '', '/en/account')
    render(<I18nProvider><App /></I18nProvider>)
    await settle()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    act(() => {
      window.history.pushState(null, '', '/sv/account')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle()
    expect(screen.getByText(/^Ett annat konto är nu inloggat/)).toBeInTheDocument()
    expect(screen.queryByText(NOTE)).toBeNull()
  })

  it('says nothing when nobody is signed in by then', async () => {
    window.sessionStorage.setItem('classbeat.other-account', 'found')
    await open(SECURITY, { ...BASE, 'GET /api/auth/session': NOBODY })
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(window.sessionStorage.getItem('classbeat.other-account')).toBeNull()
  })
})
