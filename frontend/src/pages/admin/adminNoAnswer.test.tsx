import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { json, reason, type Handler } from '../../test/fakeApi'
import { ADMIN_TEXTS } from './noAnswerTexts'
import { leaveDuring, WAITS } from '../../test/adminLeaving'
import { later, lost, never, open, pass, settle } from '../../test/openApp'
import {
  BASE, CODES, CREDIT, ENTITLEMENT, INVITES, PENDING_LOOK, PENDING_PAGE, REQUESTS, USER, USER_PATH,
  codes, detail, invite, invites, mail, models, queue, redeemCode, request, settings,
} from '../../test/adminNoAnswerData'

// #1652, part admin: every admin change that can be read back, when its answer is late or lost. What
// the server does with each is in backend/src/classbeat/admin/.

type State = object
interface Card {
  name: string
  url: string
  write: string
  /** The read that shows what became of it, and what the page first loads when that differs. */
  read: string
  load?: string
  before: State
  after: State
  act: () => Promise<void>
  button: () => HTMLElement
  answer?: unknown
  more?: Record<string, Handler | object>
  /** The texts of this call; else the general ones. */
  late?: string
  lost?: string
}

const named = (name: string | RegExp) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement
const click = async (name: string | RegExp) => {
  fireEvent.click(named(name))
  await settle()
}
const change = async (element: HTMLElement, value: string) => {
  fireEvent.change(element, { target: { value } })
  await settle()
}
const user = (name: string, write: string, button: string, before: object, after: object): Card => ({
  name, url: `/admin/users/${USER}`, write, read: `GET ${USER_PATH}`, before: detail(before), after: detail(after),
  act: () => click(button), button: () => named(button),
})
const disableName = /^Disable account.*signs them out everywhere$/
const abuse = {
  minutes: 60, requests: 1, rate_limited: 0, users: 1, limit_hits: [], moved_sessions: [],
  top_users_truncated: false, limit_hits_truncated: false, moved_sessions_truncated: false,
  top_users: [{ user_id: USER, email: 'rider@example.test', role: 'user', disabled: false, requests: 1, per_minute: 1, busiest_minute: 1, rate_limited: 0, networks: 1, sessions: 1 }],
}
const waiting = queue(request('r1', 'eve@example.test'), request('r2', 'mo@example.test'))
const declined = {
  url: '/admin/invite-requests', read: `GET ${PENDING_LOOK}`, load: `GET ${PENDING_PAGE}`, after: queue(),
  late: ADMIN_TEXTS['unknown.admin.declined.late'].replace('{check}', 'Check again'), lost: ADMIN_TEXTS['unknown.admin.declined.lost'],
  more: { 'GET /api/admin/settings': settings() },
}

const CARDS: Card[] = [
  user('disable an account', `POST ${USER_PATH}/disable`, 'Disable account', {}, { disabled_at: '2026-11-01T00:00:00Z' }),
  user('enable an account', `POST ${USER_PATH}/enable`, 'Enable account', { disabled_at: '2026-11-01T00:00:00Z' }, {}),
  user('revoke an entitlement', `POST ${USER_PATH}/entitlements/e1/revoke`, 'Revoke', { entitlements: [ENTITLEMENT] }, { entitlements: [{ ...ENTITLEMENT, revoked_at: '2026-11-01T00:00:00Z', active: false }] }),
  {
    ...user('refund a credit', `POST ${USER_PATH}/credits/l1/refund`, 'Confirm refund', { ledger: [CREDIT] }, { ledger: [{ ...CREDIT, state: 'refunded' }] }),
    act: async () => {
      if (screen.queryByRole('button', { name: 'Confirm refund' }) === null) await click('Refund')
      await click('Confirm refund')
    },
  },
  {
    name: 'disable an account from Abuse', url: '/admin/abuse', write: `POST ${USER_PATH}/disable`, read: `GET ${USER_PATH}`,
    before: detail(), after: detail({ disabled_at: '2026-11-01T00:00:00Z' }),
    more: { 'GET /api/admin/abuse?minutes=60': abuse },
    act: () => click(disableName), button: () => named(disableName),
  },
  {
    name: 'disable an invite', url: '/admin/codes', write: 'POST /api/admin/invites/i1/disable', read: `GET ${INVITES}`,
    before: invites(invite('i1')), after: invites(invite('i1', 'expired')), more: { [`GET ${CODES}`]: codes() },
    act: () => click('Disable'), button: () => named('Disable'),
  },
  {
    name: 'disable a redeem code', url: '/admin/codes', write: 'POST /api/admin/redeem-codes/c1/disable', read: `GET ${CODES}`,
    before: codes(redeemCode('c1', 'Press')), after: codes(redeemCode('c1', 'Press', { disabled_at: '2026-11-01T00:00:00Z', state: 'disabled' })),
    more: { [`GET ${INVITES}`]: invites() },
    act: () => click('Disable'), button: () => named('Disable'),
  },
  {
    name: 'save a setting', url: '/admin/settings', write: 'PUT /api/admin/settings/song_picking', read: 'GET /api/admin/settings',
    before: settings(), after: settings({ song: 'on' }),
    act: async () => {
      await change(screen.getByRole('combobox', { name: 'Song picking for' }), 'on')
      await click('Save')
    },
    button: () => named('Save'),
  },
  {
    name: 'clear a setting', url: '/admin/settings', write: 'DELETE /api/admin/settings/song_picking', read: 'GET /api/admin/settings',
    before: settings({ song: 'on' }), after: settings(),
    act: () => click("Use the environment's value"), button: () => named("Use the environment's value"),
  },
  {
    name: 'save plan limits', url: '/admin/settings', write: 'PATCH /api/admin/plans/free', read: 'GET /api/admin/settings',
    before: settings(), after: settings({ classes: 5 }),
    act: async () => {
      await change(screen.getByLabelText('Classes per month'), '5')
      await click('Save Free')
    },
    button: () => named('Save Free'),
  },
  {
    name: 'set a model route', url: '/admin/models', write: 'PUT /api/admin/models/routes/standard/design', read: 'GET /api/admin/models',
    before: models(), after: models('new-model'),
    act: async () => {
      const form = screen.getByRole('form', { name: 'Set the Free design route' })
      await change(within(form).getByLabelText('Model'), '1')
      fireEvent.click(within(form).getByRole('button', { name: 'Set route' }))
      await settle()
    },
    button: () => within(screen.getByRole('form', { name: 'Set the Free design route' })).getByRole('button'),
  },
  {
    name: 'save the sender name', url: '/admin/mail', write: 'PUT /api/admin/settings/mail_sender_name', read: 'GET /api/admin/mail',
    before: mail(), after: mail({ sender: 'Studio' }),
    act: async () => {
      await change(screen.getByRole('textbox', { name: 'Sender name' }), 'Studio')
      await click('Save')
    },
    button: () => named('Save'),
  },
  {
    name: 'use the default sender name', url: '/admin/mail', write: 'DELETE /api/admin/settings/mail_sender_name', read: 'GET /api/admin/mail',
    before: mail({ sender: 'Studio' }), after: mail(),
    act: () => click('Use the default'), button: () => named('Use the default'),
  },
  {
    name: 'switch a mail off', url: '/admin/mail', write: 'PUT /api/admin/settings/mail_kinds_disabled', read: 'GET /api/admin/mail',
    before: mail(), after: mail({ off: ['weekly_news'] }),
    act: async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'weekly news' }))
      await settle()
    },
    button: () => screen.getByRole('switch', { name: 'weekly news' }),
  },
  {
    ...declined, name: 'decline one request', write: `POST ${REQUESTS}/r1/decline`, before: waiting,
    act: async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Decline' })[0] as HTMLElement)
      await settle()
      await click('Yes, decline')
    },
    button: () => screen.getAllByRole('button', { name: 'Decline' })[0] as HTMLElement,
  },
  {
    ...declined, name: 'decline several requests', write: `POST ${REQUESTS}/decline`, before: waiting,
    act: async () => {
      const all = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Select every request on this page' })
      if (!all.checked) {
        fireEvent.click(all)
        await settle()
      }
      await click('Decline selected (2)')
      await click('Yes, decline')
    },
    button: () => named('Decline selected (2)'),
    answer: { declined: ['r1', 'r2'], skipped: [] },
  },
]

let state: State | Handler

async function show(card: Card, write: Handler) {
  state = card.before
  const read: Handler = (body, headers) => (typeof state === 'function' ? (state as Handler)(body, headers) : state)
  const api = await open(card.url, {
    ...BASE,
    ...card.more,
    ...(card.load === undefined ? {} : { [card.load]: read }),
    [card.read]: read,
    [card.write]: write,
  })
  const [method, path] = card.write.split(' ') as [string, string]
  return { sent: () => api.to(method, path).length }
}
const said = () => within(screen.getByTestId('unknown-outcome')).getByRole('alert')
const quiet = () => {
  expect(screen.queryByTestId('unknown-outcome')).toBeNull()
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

describe.each(CARDS)('$name, with no answer', (card) => {
  const late = card.late ?? 'the change had not gone through, but it still can'
  const gone = card.lost ?? 'doing it twice does no harm'
  const answer = () => card.answer ?? answerOf(card)

  it('waits, reads, sends nothing twice, and uses the answer that comes late', async () => {
    const held = later()
    const { sent } = await show(card, held.handler)
    await card.act()
    await pass(ANSWER_TIMEOUT_MS - 2000)
    quiet()
    await pass(2000)
    await settle()
    expect(said()).toHaveTextContent(late)
    expect(card.button()).toBeDisabled()
    await click('Check again')
    expect(sent()).toBe(1)
    state = card.after
    await held.give(answer())
    quiet()
    expect(sent()).toBe(1)
  })

  it('takes a late one for done when what it reads shows it', async () => {
    const { sent } = await show(card, never)
    await card.act()
    state = card.after
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    quiet()
    expect(sent()).toBe(1)
  })

  it.each([['the connection breaks', lost], ['a proxy gives up', () => json({}, 504)]] as [string, Handler][])(
    'says what it saw when %s, and then the same may be sent again',
    async (_, handler) => {
      let tries = 0
      const { sent } = await show(card, (body, headers) => {
        if (tries++ === 0) return handler(body, headers)
        state = card.after
        return answer()
      })
      await card.act()
      expect(said()).toHaveTextContent(gone)
      expect(card.button()).toBeEnabled()
      await card.act()
      expect(sent()).toBe(2)
      quiet()
    },
  )

  it('says so when it cannot look either', async () => {
    const { sent } = await show(card, (body, headers) => {
      state = () => reason(500, 'oops')
      return lost(body, headers)
    })
    await card.act()
    expect(said()).toHaveTextContent('we could not look either')
    state = card.after
    await click('Check again')
    quiet()
    expect(sent()).toBe(1)
  })
})

describe.each(CARDS)('$name, when the page is left', (card) => {
  it.each(WAITS)('sends nothing more, left during %s', async (wait) => {
    const routes = { ...card.more, ...(card.load === undefined ? {} : { [card.load]: card.before }), [card.read]: card.before }
    await leaveDuring(wait, { ...card, routes })
  })
})

/** The answers that are read; every other write's answer is not looked at. */
function answerOf(card: Card): object {
  return card.name === 'decline one request' ? request('r1', 'eve@example.test') : {}
}

describe('a second send that the server refuses because the first one acted', () => {
  it.each([
    [2, 'already_revoked'],
    [3, 'already_refunded'],
    [5, 'already_expired'],
    [6, 'already_disabled'],
    [14, 'already_decided'],
  ])('counts as done (card %i, %s)', async (index, why) => {
    const card = CARDS[index] as Card
    let tries = 0
    const { sent } = await show(card, (body, headers) => {
      if (tries++ === 0) return lost(body, headers)
      state = card.after
      return reason(409, why)
    })
    await card.act()
    await card.act()
    expect(sent()).toBe(2)
    quiet()
    expect(screen.queryByText(/already/i)).toBeNull()
  })

  it('is a refusal when nothing was in doubt', async () => {
    await show(CARDS[3] as Card, () => reason(409, 'already_refunded'))
    await (CARDS[3] as Card).act()
    expect(screen.getByRole('alert')).toHaveTextContent('That credit was refunded already.')
  })
})
