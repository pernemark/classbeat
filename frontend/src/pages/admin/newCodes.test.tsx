import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reloadPage } from '../../lib/reloadPage'
import { ADMIN_TEXTS } from './noAnswerTexts'
import { goTo } from '../../test/adminLeaving'
import {
  ADMIN, BASE, CODES, INVITES, PENDING_LOOK, PENDING_PAGE, REQUESTS, codes, invite, invites, queue, redeemCode, request, settings,
} from '../../test/adminNoAnswerData'
import { json, reason, type Handler } from '../../test/fakeApi'
import { later, lost, open, pass as wait, settle } from '../../test/openApp'

vi.mock('../../lib/reloadPage', () => ({ reloadPage: vi.fn() }))

// The admin's 12-hour window ends while new codes are on the page: `AdminLayout` shows its check instead of
// the page, and the codes, which exist nowhere else, come back after it for the same admin only (#1710).

const CODE = 'THE-NEW-CODE'
const CHECK = 'Two-factor check'
const KEPT = /Your new codes are kept, and shown again/
const GONE = /The new codes on this page are gone/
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
    verify: null as Handler | null,
    enrolled: true,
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
    'GET /api/auth/mfa': () => ({ totp_enabled: server.enrolled, recovery_codes_left: 9 }),
    'POST /api/auth/mfa/verify': (body: unknown, headers: Headers) => {
      if (server.verify !== null) return server.verify(body, headers)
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
  vi.mocked(reloadPage).mockClear()
})

describe.each(PAGES)('the code of a new $what', (page) => {
  it('is nowhere on the page during the check, and there again after it', async () => {
    const { api, writes, logs } = await windowEnds(page)
    expect(document.documentElement.outerHTML).not.toContain(CODE)
    expect(screen.getByText(KEPT)).toBeInTheDocument()
    await pass()
    expect(shown()).toEqual([expect.stringContaining(CODE)])
    // A screen reader is told that they are back, and never reads the code out by itself.
    expect(screen.getByRole('heading', { name: page.what === 'redeem code' ? 'Your new redeem code' : 'Your new invite' })).toHaveFocus()
    expect(screen.getByText(CODE).closest('[aria-live], [role="status"], [role="alert"]')).toBeNull()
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

  it('when the session read before the code is sent names another admin: the page is loaded again', async () => {
    const { api, server } = await windowEnds()
    server.session = BO
    server.whoami = () => ({ email: 'bo@example.test' })
    await pass()
    expect(reloadPage).toHaveBeenCalled()
    expect(api.to('POST', '/api/auth/mfa/verify')).toHaveLength(0)
    expect(document.documentElement.outerHTML).not.toContain(CODE)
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

  it.each([
    ['the code had an answer', null],
    ['its answer, with the new cookie, was lost', lost],
  ])('when the server knows nobody any more (%s), and the page says so', async (_, verify) => {
    const { server } = await windowEnds()
    server.verify = verify
    server.whoami = () => reason(401, 'not_authenticated')
    await pass()
    expect(screen.getByRole('alert')).toHaveTextContent('You are not signed in here any more.')
    expect(screen.getByText(GONE)).toBeInTheDocument()
    expect(screen.queryByText(KEPT)).toBeNull()
    await click('Reload the page')
    expect(reloadPage).toHaveBeenCalledOnce()
  })
})

describe('the answer to the code is lost', () => {
  const sent = (api: Awaited<ReturnType<typeof windowEnds>>['api']) => api.to('POST', '/api/auth/mfa/verify').length

  it('and it went through: the area opens, with the codes, and nothing is loaded again', async () => {
    const { api, server } = await windowEnds()
    server.verify = (body, headers) => {
      server.fresh = true
      return lost(body, headers)
    }
    const reads = api.to('GET', '/api/auth/session').length
    await pass()
    expect(shown()).toEqual([expect.stringContaining(CODE)])
    expect(sent(api)).toBe(1)
    expect(api.to('GET', '/api/auth/session').length).toBeGreaterThan(reads + 1) // the token's, and the page's own
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('and it did not: the admin is asked for a new code, which brings the codes back', async () => {
    const { api, server } = await windowEnds()
    server.verify = lost
    await pass()
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.check.not'])).toBeInTheDocument()
    expect(screen.getByText(KEPT)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /reload/i })).toBeNull()
    expect(screen.getByLabelText('Authenticator or recovery code')).toHaveValue('') // not sent again by itself, nor by Enter
    await wait(ANSWER_TIMEOUT_MS)
    expect(sent(api)).toBe(1)
    server.verify = null
    await pass()
    expect(sent(api)).toBe(2)
    expect(shown()).toEqual([expect.stringContaining(CODE)])
    // A later check has nothing to say about that one.
    server.fresh = false
    await click('Create invite')
    expect(screen.queryByText(ADMIN_TEXTS['unknown.admin.check.not'])).toBeNull()
  })

  it('and the next code is wrong: only that is said', async () => {
    const { api, server } = await windowEnds()
    server.verify = lost
    await pass()
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.check.not'])).toBeInTheDocument()
    server.verify = () => reason(400, 'invalid_code')
    await pass()
    expect(sent(api)).toBe(2)
    expect(screen.queryByText(ADMIN_TEXTS['unknown.admin.check.not'])).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('That code is not right.')
    expect(screen.getByText(KEPT)).toBeInTheDocument()
  })

  it('and the look had none either: Try again looks once more', async () => {
    const { api, server } = await windowEnds()
    server.verify = lost
    server.whoami = lost
    await pass()
    expect(screen.getByText(KEPT)).toBeInTheDocument()
    server.whoami = null
    await click('Try again')
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.check.not'])).toBeInTheDocument()
    expect(sent(api)).toBe(1)
  })

  it('or only late: the page waits, asks nothing, and goes on with the answer', async () => {
    const { api, server } = await windowEnds()
    const answer = later()
    server.verify = answer.handler
    const looks = api.to('GET', '/api/admin/whoami').length
    await pass()
    await wait(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.check.late'])).toBeInTheDocument()
    expect(screen.getByText(KEPT)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /reload/i })).toBeNull()
    expect(api.to('GET', '/api/admin/whoami')).toHaveLength(looks)
    server.fresh = true
    await answer.give({ ok: true })
    expect(shown()).toEqual([expect.stringContaining(CODE)])
  })

  it.each([true, false])('or late, and the admin has the page look (it went through: %s)', async (through) => {
    const { api, server } = await windowEnds()
    server.verify = later().handler
    await pass()
    await wait(ANSWER_TIMEOUT_MS)
    server.fresh = through
    await click('Check again')
    expect(sent(api)).toBe(1)
    if (through) {
      expect(shown()).toEqual([expect.stringContaining(CODE)])
      return
    }
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.check.not'])).toBeInTheDocument()
    server.verify = null
    await pass()
    expect(sent(api)).toBe(2)
    expect(shown()).toEqual([expect.stringContaining(CODE)])
  })
})

it('says that codes wait while two-factor has to be set up', async () => {
  const { server } = await windowEnds()
  server.enrolled = false
  server.verify = lost // the look after it finds two-factor off
  await pass()
  expect(screen.getByRole('heading', { name: 'Set up two-factor' })).toBeInTheDocument()
  expect(screen.getByText(KEPT)).toBeInTheDocument()
})

it.each([
  ['has no answer', lost],
  ['is not available', () => reason(503, 'admin_unavailable')],
] as [string, Handler][])('the codes are kept when the admin area %s after the check', async (_, answer) => {
  const { server } = await windowEnds()
  server.whoami = answer
  await pass()
  expect(document.documentElement.outerHTML).not.toContain(CODE)
  expect(screen.getByText(KEPT)).toBeInTheDocument()
  server.whoami = null
  await click('Try again')
  expect(shown()).toEqual([expect.stringContaining(CODE)])
})
