import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { json, reason, type Handler } from '../../test/fakeApi'
import {
  BASE, CODES, INVITES, PENDING_PAGE, USER, USER_PATH,
  codes, detail, invite, invites, mail, models, queue, redeemCode, settings,
} from '../../test/adminNoAnswerData'
import { firstThen, later, never, open, pass, press, settle } from '../../test/openApp'

// #1728: every admin read that brings nothing says so and offers "Try again".

const NO_ANSWER = 'We stopped waiting for the server. It is safe to try again.'

const user = (email: string) => ({
  id: email, email, created_at: '2026-10-01T10:00:00Z', role: 'user', disabled_at: null, features: [],
  plan: { id: 'free', name: 'Free', source: null, ends_at: null }, classes_held: 1, classes_limit: 3, cost_micros: 0,
})
const users = (next: number | null, ...emails: string[]) => ({ users: emails.map(user), next_offset: next })
const USERS = '/api/admin/users?offset=0&limit=50'
const sums = { runs: 0, jobs: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_micros: 0 }
const usage = {
  month: '2026-10', period: '2026-10-01', totals: { ...sums, classes: 0, revisions: 0, saves: 0 }, by_plan: [],
  by_kind_model: [], jobs_by_kind: [], top_users: [], price_versions: [], prices_version: '2026-10-29', prices: [],
}
const jobs = { days: 7, states: [], waiting_approvals: [], failures: [], uncertain_operations: [] }
const events = { events: [], truncated: false }
const abuse = {
  minutes: 60, requests: 0, rate_limited: 0, users: 0, top_users: [], limit_hits: [], moved_sessions: [],
  top_users_truncated: false, limit_hits_truncated: false, moved_sessions_truncated: false,
}

interface Page {
  name: string
  url: string
  /** The read that gets no answer. */
  read: string
  answer: object
  /** What shows that it was read. */
  shown: () => unknown
  more?: Record<string, object>
}

const heading = (name: string) => () => screen.getByRole('heading', { name })
const text = (value: string | RegExp) => () => screen.getByText(value)

const PAGES: Page[] = [
  { name: 'Users', url: '/admin/users', read: USERS, answer: users(null, 'rider@example.test'), shown: text('rider@example.test') },
  { name: 'one user', url: `/admin/users/${USER}`, read: USER_PATH, answer: detail(), shown: heading('rider@example.test') },
  { name: 'invites', url: '/admin/codes', read: INVITES, answer: invites(), shown: text('No invites yet.'), more: { [`GET ${CODES}`]: codes() } },
  { name: 'redeem codes', url: '/admin/codes', read: CODES, answer: codes(), shown: text('No redeem codes yet.'), more: { [`GET ${INVITES}`]: invites() } },
  { name: 'invite requests', url: '/admin/invite-requests', read: PENDING_PAGE, answer: queue(), shown: text('No pending requests.'), more: { 'GET /api/admin/settings': settings() } },
  { name: 'usage', url: '/admin/usage', read: '/api/admin/usage', answer: usage, shown: text('Nothing this month.') },
  { name: 'jobs', url: '/admin/jobs', read: '/api/admin/jobs?days=7', answer: jobs, shown: text('No jobs.'), more: { 'GET /api/admin/player-events': events } },
  { name: 'player events', url: '/admin/jobs', read: '/api/admin/player-events', answer: events, shown: text('No undelivered player events.'), more: { 'GET /api/admin/jobs?days=7': jobs } },
  { name: 'abuse', url: '/admin/abuse', read: '/api/admin/abuse?minutes=60', answer: abuse, shown: text('No requests in this window.') },
  { name: 'audit log', url: '/admin/audit', read: '/api/admin/audit?limit=50', answer: { rows: [], next_before: null }, shown: text('No entries match.') },
  { name: 'settings', url: '/admin/settings', read: '/api/admin/settings', answer: settings(), shown: heading('Song picking') },
  { name: 'mail', url: '/admin/mail', read: '/api/admin/mail', answer: mail(), shown: heading('Notifications') },
  { name: 'models', url: '/admin/models', read: '/api/admin/models', answer: models(), shown: heading('Free') },
]

const failed = () => screen.getByTestId('read-failed')
const retry = async () => {
  fireEvent.click(within(failed()).getByRole('button', { name: 'Try again' }))
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('an admin read with no answer', () => {
  it.each(PAGES)('$name says so and reads again on "Try again"', async ({ url, read, answer, shown, more }) => {
    const api = await open(url, { ...BASE, ...more, [`GET ${read}`]: firstThen(never, answer) })
    expect(screen.queryByTestId('read-failed')).toBeNull()

    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(within(failed()).getByRole('alert')).toHaveTextContent(NO_ANSWER)

    await retry()
    expect(screen.queryByTestId('read-failed')).toBeNull()
    expect(shown()).toBeTruthy()
    expect(api.to('GET', read)).toHaveLength(2)
  })

  it('keeps the way back when the next page of users does not come, and shows no rows of another page', async () => {
    await open('/admin/users', { ...BASE, [`GET ${USERS}`]: users(50, 'rider@example.test'), 'GET /api/admin/users?offset=50&limit=50': never })
    await press('Next')
    expect(screen.getByText('rider@example.test')).toBeTruthy()

    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(failed()).toHaveTextContent(NO_ANSWER)
    expect(screen.queryByText('rider@example.test')).toBeNull()

    await press('Previous')
    expect(screen.getByText('rider@example.test')).toBeTruthy()
  })

  it('says "Loading" over the rows of the page before while the next one comes', async () => {
    const next = later()
    await open('/admin/users', { ...BASE, [`GET ${USERS}`]: users(50, 'rider@example.test'), 'GET /api/admin/users?offset=50&limit=50': next.handler })
    await press('Next')
    expect(screen.getByText('rider@example.test')).toBeTruthy()
    expect(screen.getByText('Loading')).toBeTruthy()
    await next.give(json(users(null, 'late@example.test')))
    expect(screen.queryByText('Loading')).toBeNull()
  })

  it('offers to read the plans again on the invite form', async () => {
    const requested = {
      id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'ann.rider@example.test', heard_from: null, instructor: true, locale: 'en',
      has_account: false, state: 'pending', plan_id: null, grant_days: null, invite: null, decided_by: null, decided_at: null,
      created_at: '2026-10-28T09:00:00Z',
    }
    const api = await open('/admin/invite-requests', {
      ...BASE, [`GET ${PENDING_PAGE}`]: queue(requested), 'GET /api/admin/settings': firstThen(() => json({}, 500), settings()),
    })
    await press('Approve')
    await retry()
    expect(screen.queryByTestId('read-failed')).toBeNull()
    expect(api.to('GET', '/api/admin/settings')).toHaveLength(2)
  })

  it('reads the same search again when it is sent again', async () => {
    const api = await open('/admin/users', { ...BASE, [`GET ${USERS}`]: firstThen(users(null), users(null, 'new@example.test')) })
    await press('Search')
    expect(screen.getByText('new@example.test')).toBeTruthy()
    expect(api.to('GET', USERS)).toHaveLength(2)
  })

  it('reads the window that is shown when a change answers after the window was changed', async () => {
    const write = later()
    const row = {
      user_id: USER, email: 'rider@example.test', role: 'user', disabled: false, requests: 1, per_minute: 1,
      busiest_minute: 1, rate_limited: 0, networks: 1, sessions: 1,
    }
    const api = await open('/admin/abuse', {
      ...BASE,
      'GET /api/admin/abuse?minutes=60': { ...abuse, top_users: [row] },
      'GET /api/admin/abuse?minutes=240': firstThen({ ...abuse, minutes: 240 }, never),
      [`POST ${USER_PATH}/disable`]: write.handler,
    })
    await press(/^Disable account/)
    fireEvent.change(screen.getByRole('combobox', { name: 'Window' }), { target: { value: '240' } })
    await settle()
    await write.give(json({}))
    expect(api.to('GET', '/api/admin/abuse?minutes=240')).toHaveLength(2)

    // The read after the change belongs to this window, so what it brings (here nothing) is said here.
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(failed()).toHaveTextContent(NO_ANSWER)
    expect(screen.getByText('No requests in this window.')).toBeTruthy()
  })

  const invitePage = (write: Handler, read: Handler) => open('/admin/codes', {
    ...BASE, [`GET ${CODES}`]: codes(redeemCode('c1', 'Press')), [`GET ${INVITES}`]: read,
    'POST /api/admin/invites/i1/disable': write,
  })

  it.each([
    ['went through', () => json({})],
    ['was refused', () => reason(409, 'already_expired')],
  ])('keeps the rows and claims nothing when the read after a change that %s fails', async (_, write) => {
    await invitePage(write, firstThen(invites(invite('i1')), () => json({}, 500), invites()))
    fireEvent.click(screen.getAllByRole('button', { name: 'Disable' })[0] as HTMLElement)
    await settle()

    expect(failed()).not.toHaveTextContent('went through')
    expect(screen.getAllByRole('button', { name: 'Disable' })).not.toHaveLength(0)

    await retry()
    expect(screen.queryByTestId('read-failed')).toBeNull()
    expect(screen.getByText('No invites yet.')).toBeTruthy()
  })

  it('keeps the account on screen, with "Try again" over it, when it cannot be read after a change', async () => {
    await open(`/admin/users/${USER}`, {
      ...BASE, [`GET ${USER_PATH}`]: firstThen(detail(), never),
      [`POST ${USER_PATH}/disable`]: () => json({}),
    })
    await press('Disable account')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(failed()).toHaveTextContent(NO_ANSWER)
    expect(screen.getByRole('heading', { name: 'rider@example.test' })).toBeTruthy()
  })
})
