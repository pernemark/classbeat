import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { goTo } from '../../test/adminLeaving'
import {
  ADMIN, BASE, CODES, INVITES, PENDING_LOOK, PENDING_PAGE, REQUESTS, codes, invite, invites, queue, redeemCode, request, settings,
} from '../../test/adminNoAnswerData'
import { json, reason, type Handler } from '../../test/fakeApi'
import { lost, never, open, settle } from '../../test/openApp'

// The admin's 12-hour window ends while new codes are on the page: `AdminLayout` shows its check instead of
// the page, and the codes, which exist nowhere else, come back after it for the same admin only (#1710).

const CODE = 'THE-NEW-CODE'
const CHECK = 'Two-factor check'
const KEPT = /Your new codes are shown again/
const shown = () => screen.queryAllByTestId('one-time-code').map((box) => box.textContent)
const click = async (name: string, nth = 0) => {
  fireEvent.click(screen.getAllByRole('button', { name })[nth] as HTMLElement)
  await settle()
}
const fill = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
const pass = async () => {
  fill('Authenticator or recovery code', '123456')
  await act(async () => {
    fireEvent.submit(screen.getByLabelText('Authenticator or recovery code').closest('form') as HTMLFormElement)
    await Promise.resolve()
  })
  await settle()
}
const waiting = queue(request('r1', 'eve@example.test'))

const PAGES = [
  { what: 'invite', url: '/admin/codes', write: 'POST /api/admin/invites', made: { code: CODE, invite: invite('i9') }, make: () => click('Create invite') },
  {
    what: 'redeem code', url: '/admin/codes', write: 'POST /api/admin/redeem-codes', made: { code: CODE, redeem_code: redeemCode('c9', 'Press') },
    make: async () => {
      fill('Label', 'Press')
      fill('Can be redeemed until', '2027-01-01')
      await click('Create redeem code')
    },
  },
  {
    what: 'approval', url: '/admin/invite-requests', write: `POST ${REQUESTS}/r1/approve`,
    made: { request: { ...request('r1', 'eve@example.test'), state: 'issued' }, code: CODE, email: 'not_requested' },
    make: async () => {
      await click('Approve')
      await click('Approve and create code')
    },
  },
] as const
type Page = (typeof PAGES)[number]

/** A server whose window ends right after the code was made: the list read after it is refused. */
async function windowEnds(page: Page = PAGES[0]) {
  const server = {
    fresh: true,
    session: ADMIN as object | Handler,
    /** Instead of the usual answer. */
    whoami: null as Handler | null,
  }
  const gated = (answer: object): Handler => () => (server.fresh ? answer : reason(403, 'mfa_required'))
  const writes = vi.spyOn(Storage.prototype, 'setItem')
  const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level))
  const api = await open(page.url, {
    ...BASE,
    'GET /api/auth/session': (body: unknown, headers: Headers) =>
      typeof server.session === 'function' ? (server.session as Handler)(body, headers) : server.session,
    'GET /api/admin/whoami': (body: unknown, headers: Headers) =>
      server.whoami !== null ? server.whoami(body, headers) : gated({ email: 'ann@example.test' })(body, headers),
    'GET /api/auth/mfa': { totp_enabled: true, recovery_codes_left: 9 },
    'POST /api/auth/mfa/verify': () => {
      server.fresh = true
      return { ok: true }
    },
    'POST /api/auth/logout': { ok: true },
    'POST /api/auth/login': ADMIN.user,
    'GET /api/admin/settings': gated(settings()),
    [`GET ${INVITES}`]: gated(invites()),
    [`GET ${CODES}`]: gated(codes()),
    [`GET ${PENDING_PAGE}`]: gated(waiting),
    [`GET ${PENDING_LOOK}`]: gated(waiting),
    [page.write]: () => {
      if (!server.fresh) return reason(403, 'mfa_required')
      server.fresh = false
      return json(page.made, 201)
    },
  })
  await page.make()
  expect(screen.getByRole('heading', { name: CHECK })).toBeInTheDocument()
  return { api, server, writes, logs }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

describe.each(PAGES)('the code of a new $what', (page) => {
  it('is nowhere on the page during the check, and there again after it', async () => {
    const { api, writes, logs } = await windowEnds(page)
    expect(document.documentElement.outerHTML).not.toContain(CODE)
    expect(screen.getByText(KEPT)).toBeInTheDocument()
    await pass()
    expect(shown()).toEqual([expect.stringContaining(CODE)])
    if (page.what === 'approval') expect(shown()[0]).toContain('Send this code to eve@example.test yourself.')
    // Never written down.
    expect(JSON.stringify(writes.mock.calls)).not.toContain(CODE)
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain(CODE)
    expect(window.location.href + JSON.stringify(window.history.state)).not.toContain(CODE)
    expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(CODE)
    expect(JSON.stringify(api.calls)).not.toContain(CODE)
    // Closed is closed, also for a later check.
    await click('Done')
    expect(shown()).toEqual([])
  })
})

const BO = { ...ADMIN, user: { ...ADMIN.user, id: 'u2', email: 'bo@example.test' } }

describe('the codes are gone', () => {
  it('once closed: the next check neither names nor brings them back', async () => {
    const { server } = await windowEnds()
    await pass()
    await click('Done')
    server.fresh = false
    await click('Create invite')
    expect(screen.getByRole('heading', { name: CHECK })).toBeInTheDocument()
    expect(screen.queryByText(KEPT)).toBeNull()
    await pass()
    expect(shown()).toEqual([])
  })

  it.each([
    ['during the check', () => Promise.resolve()],
    ['after it', pass],
  ])('when the page is left %s, also when the admin comes back', async (_, before) => {
    const { server } = await windowEnds()
    await before()
    await goTo('/admin/audit')
    expect(document.documentElement.outerHTML).not.toContain(CODE)
    expect(screen.queryByText(KEPT)).toBeNull()
    await goTo('/admin/codes')
    if (!server.fresh) await pass()
    expect(screen.getByRole('button', { name: 'Create invite' })).toBeInTheDocument()
    expect(shown()).toEqual([])
  })

  it('when the admin signs out, also when they sign in again', async () => {
    const { server } = await windowEnds()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'ann@example.test' }), { button: 0, ctrlKey: false })
    await settle()
    server.session = { authenticated: false, csrf_token: 'a' }
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    await settle()
    expect(screen.queryByRole('heading', { name: CHECK })).toBeNull()
    expect(document.documentElement.outerHTML).not.toContain(CODE)
    await goTo('/admin/codes')
    fireEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'Sign in' }))
    await settle()
    fill('Email', 'ann@example.test')
    fill('Password', 'a long enough one')
    server.session = ADMIN
    server.fresh = true
    fireEvent.submit(screen.getByLabelText('Password').closest('form') as HTMLFormElement)
    await settle()
    await goTo('/admin/codes')
    expect(screen.getByRole('button', { name: 'Create invite' })).toBeInTheDocument()
    expect(shown()).toEqual([])
  })

  it('when the session read after the check names another admin', async () => {
    const { server } = await windowEnds()
    server.session = BO
    server.whoami = never // gone at once, not only when the admin area answers
    await pass()
    expect(screen.queryByText(KEPT)).toBeNull()
    expect(shown()).toEqual([])
  })

  it('when only the admin area names another admin: the session read brought nothing', async () => {
    const { server } = await windowEnds()
    server.whoami = () => ({ email: 'bo@example.test' })
    const usual = server.session
    let reads = 0
    server.session = (body, headers) => (reads++ === 0 ? usual : lost(body, headers)) // the token for the code, then none
    await pass()
    expect(screen.getByText('Signed in as admin: bo@example.test')).toBeInTheDocument()
    expect(shown()).toEqual([])
  })

  it('when the server knows nobody any more, also when it knows the admin again', async () => {
    const { server } = await windowEnds()
    server.whoami = () => reason(401, 'not_authenticated')
    await pass()
    server.whoami = null
    await click('Try again')
    expect(screen.getByRole('button', { name: 'Create invite' })).toBeInTheDocument()
    expect(shown()).toEqual([])
  })
})

it.each([
  ['has no answer', lost],
  ['is not available', () => reason(503, 'admin_unavailable')],
] as [string, Handler][])('the codes are kept when the admin area %s after the check', async (_, answer) => {
  const { server } = await windowEnds()
  server.whoami = answer
  await pass()
  expect(document.documentElement.outerHTML).not.toContain(CODE)
  server.whoami = null
  await click('Try again')
  expect(shown()).toEqual([expect.stringContaining(CODE)])
})
