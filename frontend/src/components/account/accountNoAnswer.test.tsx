import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { en } from '../../i18n/en'
import { PLAN_FREE, SIGNED_IN, json, reason, type Handler } from '../../test/fakeApi'
import { later, lost, never, open, pass, settle } from '../../test/openApp'
import { CREATION_OPTIONS, installPasskeys, uninstallPasskeys } from '../../test/passkeyMock'

// #1651, AC1 and AC2: every change on the account page and its connections, when its answer is late or
// lost. The page reads the state again, says what it saw, and lets the same be sent again only when no
// answer can come any more. What the server does with each call is in backend/src/classbeat/.

type State = object
interface Card {
  name: string
  url: string
  write: string
  /** The state behind the card, before and after the change went through. */
  read: string
  before: State
  after: State
  /** Presses what sends the change; it is the same for the second try. */
  act: () => Promise<void>
  /** The button that may not work while the answer can still come. */
  button: () => HTMLElement
  answer?: unknown
  /** What is said once it went through; else the general note. */
  went?: string
  /** What is said instead when the page found it by looking, without the answer. */
  found?: string
  lost?: string
  more?: Record<string, Handler | object>
}

const UNKNOWN = { late: 'the change had not gone through, but it still can', lost: 'doing it twice does no harm' }
const ACCOUNT = {
  'GET /api/auth/oauth/providers': { providers: [] },
  'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
  'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
  'GET /api/auth/sessions': [],
  'GET /api/auth/passkeys': { passkeys: [], enabled: false, max: 10 },
}
const HERE = { id: 's1', created_at: '2026-10-01T10:00:00Z', last_seen_at: '2026-11-01T10:00:00Z', user_agent: 'This one', location_changed_at: null, current: true }
const OTHER = { ...HERE, id: 's2', user_agent: 'Old phone', current: false }
const WORK = { id: 'p1', label: 'Work laptop', transports: ['internal'], synced: false, created_at: '2026-10-01T10:00:00Z', last_used_at: null }
const keys = (...passkeys: object[]) => ({ passkeys, enabled: true, max: 10 })
const GOOGLE = { id: 'i1', provider: 'google', created_at: '2026-10-01T10:00:00Z', email: null }
const ways = (...identities: object[]) => ({ identities, has_password: true, available: ['google'] })
const connection = (provider: string, connected_at = '2026-10-28T10:00:00Z') => ({
  id: `c-${provider}`, provider, status: 'connected', last_error: null, connected_at, last_used_at: null, expires_at: null, account: null,
})
const SWEDEBEAT = { enabled: true, available: true, uses_swedebeat: true }
const list = (...connections: object[]) => ({ connections, swedebeat: SWEDEBEAT })
const spotify = (more: object = {}) => ({
  status: 'connected', client_id: '0123456789abcdef0123456789abcdef', last_error: null, last_error_message: null,
  callback_url: 'http://127.0.0.1:8000/oauth/spotify/callback', pool_consent: false, consent_version: null,
  consent_text: 'What the consent says.', song_picking_enabled: true, ...more,
})
const player = (status: string) => ({ status, last_error: null, connected_at: status === 'connected' ? '2026-11-10T10:00:00Z' : null, link_enabled: true })

const named = (name: string) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement
const click = async (name: string) => {
  fireEvent.click(named(name))
  await settle()
}
/** A button that asks first (#1688), and its yes: the dialog's button has the same name and is the last. */
const confirmed = async (name: string) => {
  await click(name)
  await click(name)
}
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

const CARDS: Card[] = [
  {
    name: 'sign out one of the other devices', url: '#security', write: 'DELETE /api/auth/sessions/s2',
    read: 'GET /api/auth/sessions', before: [HERE, OTHER], after: [HERE],
    act: () => click(en['devices.signOutThis']), button: () => named(en['devices.signOutThis']),
  },
  {
    name: 'remove a passkey', url: '#security', write: 'DELETE /api/auth/passkeys/p1',
    read: 'GET /api/auth/passkeys', before: keys(WORK), after: keys(),
    act: () => confirmed('Remove Work laptop'), button: () => named('Remove Work laptop'),
  },
  {
    name: 'rename a passkey', url: '#security', write: 'PATCH /api/auth/passkeys/p1',
    read: 'GET /api/auth/passkeys', before: keys(WORK), after: keys({ ...WORK, label: 'Desk' }),
    act: async () => {
      if (screen.queryByLabelText(en['passkey.nameLabel']) === null) await click('Rename Work laptop')
      type(en['passkey.nameLabel'], 'Desk')
      await click(en['passkey.save'])
    },
    button: () => named('Remove Work laptop'),
  },
  {
    name: 'add a passkey', url: '#security', write: 'POST /api/auth/passkeys/register/finish',
    read: 'GET /api/auth/passkeys', before: keys(), after: keys(WORK),
    more: { 'POST /api/auth/passkeys/register/start': { publicKey: CREATION_OPTIONS } },
    act: () => click('Add a passkey'), button: () => named('Add a passkey'),
    lost: 'Your device may have saved it anyway: delete it there, then add a passkey again.',
    found: 'there is a new passkey in your list now: Work laptop. If that is not the one you just made, add yours again.',
  },
  {
    name: 'unlink a sign-in method', url: '#security', write: 'DELETE /api/auth/identities/i1',
    read: 'GET /api/auth/identities', before: ways(GOOGLE), after: ways(),
    act: () => confirmed('Unlink Google'), button: () => named('Unlink Google'),
  },
  {
    name: 'change the mail preferences', url: '#data', write: 'PUT /api/mail/preferences',
    read: 'GET /api/mail/preferences', before: { unsubscribed_all: false, opted_out: [] }, after: { unsubscribed_all: true, opted_out: [] },
    answer: { unsubscribed_all: true, opted_out: [] },
    act: async () => {
      fireEvent.click(screen.getByRole('switch', { name: en['mailprefs.all'] }))
      await settle()
    },
    button: () => screen.getByRole('switch', { name: en['mailprefs.all'] }),
  },
  {
    name: 'change the language', url: '#appearance', write: 'PUT /api/account/locale',
    read: 'GET /api/auth/session',
    before: { ...SIGNED_IN, locales: ['en', 'sv'], user: { ...SIGNED_IN.user, locale: null } },
    after: { ...SIGNED_IN, locales: ['en', 'sv'], user: { ...SIGNED_IN.user, locale: 'en' } },
    act: async () => {
      fireEvent.change(screen.getByRole('combobox', { name: en['language.label'] }), { target: { value: 'en' } })
      await settle()
    },
    button: () => screen.getByRole('combobox', { name: en['language.label'] }),
  },
  {
    name: "withdraw the player's consent", url: '', write: 'DELETE /api/auth/player-consent',
    read: 'GET /api/auth/player-consent', before: { enabled: true, consent_at: '2026-11-01T10:00:00Z' }, after: { enabled: true, consent_at: null },
    act: () => click(en['player.consent.withdraw']), button: () => named(en['player.consent.withdraw']),
    went: en['player.consent.withdrawn'],
  },
  {
    name: 'redeem a code', url: '#plan', write: 'POST /api/account/redeem',
    read: 'GET /api/account/plan', before: PLAN_FREE, after: { ...PLAN_FREE, plan: 'pro', name: 'Professional', source: 'code', ends_at: '2027-01-01T00:00:00Z' },
    act: async () => {
      type(en['plan.redeemLabel'], 'GIFT-1')
      await click(en['plan.redeem'])
    },
    button: () => named(en['plan.redeem']),
    went: en['plan.redeemed'],
  },
  {
    name: 'start the trial', url: '#plan', write: 'POST /api/account/trial',
    read: 'GET /api/account/plan', before: { ...PLAN_FREE, trial: { plan: 'instructor', days: 14 } },
    after: { ...PLAN_FREE, plan: 'instructor', name: 'Individual', source: 'trial', ends_at: '2027-01-01T00:00:00Z' },
    act: () => click('Start 14-day trial'), button: () => named('Start 14-day trial'),
    went: en['plan.trialStarted'],
  },
  {
    name: 'disconnect MOWL', url: '', write: 'DELETE /api/connections/mowl',
    read: 'GET /api/connections', before: list(connection('mowl')), after: list(),
    act: async () => {
      await click(en['mowl.disconnect'])
      await click(en['mowl.yesDisconnect'])
    },
    button: () => named(en['mowl.disconnect']),
    went: en['mowl.disconnected'],
  },
  {
    name: 'disconnect Swedebeat', url: '', write: 'DELETE /api/connections/swedebeat',
    read: 'GET /api/connections', before: list(connection('swedebeat')), after: list(),
    more: { 'PUT /api/connections/swedebeat/preference': { uses_swedebeat: false } },
    act: async () => {
      await click(en['swed.disconnect'])
      await click(en['swed.disconnectYes'])
    },
    button: () => named(en['swed.disconnect']),
    went: en['swed.disconnected'],
  },
  {
    name: 'connect MOWL', url: '', write: 'POST /api/connections/mowl',
    read: 'GET /api/connections', before: list(), after: list(connection('mowl')), answer: connection('mowl'),
    act: async () => {
      if (screen.queryByRole('dialog') === null) await click(en['mowl.connectButton'])
      type(en['mowl.emailLabel'], 'rider@example.test')
      type(en['mowl.passwordLabel'], 'a mowl password')
      await click(en['mowl.connectButton'])
    },
    button: () => within(screen.getByRole('dialog')).getByRole('button', { name: en['mowl.connectButton'] }),
    went: en['mowl.connected'],
    lost: 'the new MOWL connection had not been saved. You can type your password and try again.',
  },
  {
    name: 'connect Swedebeat', url: '', write: 'POST /api/connections/swedebeat',
    read: 'GET /api/connections', before: list(), after: list(connection('swedebeat')), answer: connection('swedebeat'),
    more: { 'PUT /api/connections/swedebeat/preference': { uses_swedebeat: true } },
    act: async () => {
      if (screen.queryByRole('dialog') === null) await click(en['swed.connect'])
      type(en['swed.email'], 'rider@example.test')
      type(en['swed.password'], 'a swedebeat password')
      const box = screen.getByRole<HTMLInputElement>('checkbox')
      if (!box.checked) fireEvent.click(box)
      await click(en['swed.connect'])
    },
    button: () => within(screen.getByRole('dialog')).getByRole('button', { name: en['swed.connect'] }),
    went: en['swed.connected'],
    lost: 'the new Swedebeat connection had not been saved.',
  },
  {
    name: 'disconnect Spotify', url: '/spotify', write: 'DELETE /api/connections/spotify',
    read: 'GET /api/connections/spotify', before: spotify(), after: spotify({ status: 'not_connected', client_id: null }),
    act: async () => {
      await click(en['spot.disconnect'])
      await click(en['spot.disconnectYes'])
    },
    button: () => named(en['spot.disconnect']),
    went: en['spot.disconnected'],
  },
  {
    name: 'allow the working playlist', url: '/spotify', write: 'PUT /api/connections/spotify/pool-consent',
    read: 'GET /api/connections/spotify', before: spotify(), after: spotify({ pool_consent: true }),
    act: async () => {
      fireEvent.click(screen.getByRole('switch', { name: en['consent.label'] }))
      await settle()
    },
    button: () => screen.getByRole('switch', { name: en['consent.label'] }),
    went: en['consent.given'],
  },
  {
    name: 'withdraw the working playlist', url: '/spotify', write: 'DELETE /api/connections/spotify/pool-consent',
    read: 'GET /api/connections/spotify', before: spotify({ pool_consent: true }), after: spotify(),
    act: async () => {
      fireEvent.click(screen.getByRole('switch', { name: en['consent.label'] }))
      await settle()
      await click(en['consent.yesRevoke'])
    },
    button: () => screen.getByRole('switch', { name: en['consent.label'] }),
    went: en['consent.withdrawn'],
  },
  {
    name: 'disconnect the player', url: '/player', write: 'DELETE /api/connections/player',
    read: 'GET /api/connections/player', before: player('connected'), after: player('not_connected'),
    answer: { disconnected: true, link_may_remain: false },
    act: async () => {
      await click(en['player.disconnect'])
      await click(en['player.disconnectYes'])
    },
    button: () => named(en['player.disconnect']),
    went: en['player.disconnected'],
  },
]

let state: State | Handler

async function show(card: Card, write: Handler) {
  state = card.before
  const api = await open(`/en/account${card.url}`, {
    ...ACCOUNT,
    ...card.more,
    [card.read]: (body: unknown, headers: Headers) => (typeof state === 'function' ? (state as Handler)(body, headers) : state),
    [card.write]: write,
  })
  const [method, path] = card.write.split(' ') as [string, string]
  return { sent: () => api.to(method, path).length }
}
const box = () => screen.getByTestId('unknown-outcome')
const said = () => within(box()).getByRole('alert')
const quiet = () => {
  expect(screen.queryByTestId('unknown-outcome')).toBeNull()
}

beforeEach(() => {
  vi.useFakeTimers()
  installPasskeys()
})
afterEach(() => {
  cleanup()
  uninstallPasskeys()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe.each(CARDS)('$name, with no answer', (card) => {
  const went = card.went ?? en['unknown.write.went']
  const found = card.found ?? went

  it('waits, reads the state, sends nothing twice, and uses the answer that comes late', async () => {
    const answer = later()
    const { sent } = await show(card, answer.handler)
    await card.act()
    await pass(ANSWER_TIMEOUT_MS - 2000)
    quiet()
    await pass(2000)
    await settle()
    expect(said()).toHaveTextContent(UNKNOWN.late)
    expect(card.button()).toBeDisabled()
    await click('Check again')
    expect(said()).toHaveTextContent(UNKNOWN.late)
    expect(sent()).toBe(1)
    state = card.after
    await answer.give(card.answer ?? {})
    quiet()
    expect(screen.getByText(went, { exact: false })).toBeInTheDocument()
    expect(sent()).toBe(1)
  })

  it('takes a late one for done when the state shows it, and says so once', async () => {
    const answer = later()
    const { sent } = await show(card, answer.handler)
    await card.act()
    state = card.after
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    quiet()
    expect(screen.getByText(found, { exact: false })).toBeInTheDocument()
    await answer.give(card.answer ?? {})
    expect(screen.getAllByText(found, { exact: false })).toHaveLength(1)
    expect(sent()).toBe(1)
  })

  it.each([['the connection breaks', lost], ['a proxy gives up', () => json({}, 504)]] as [string, Handler][])(
    'says what it saw when %s, and then the same may be sent again',
    async (_, handler) => {
      let tries = 0
      const { sent } = await show(card, (body, headers) => {
        if (tries++ === 0) return handler(body, headers)
        state = card.after
        return card.answer ?? {}
      })
      await card.act()
      expect(said()).toHaveTextContent(card.lost ?? UNKNOWN.lost)
      expect(card.button()).toBeEnabled()
      await card.act()
      expect(sent()).toBe(2)
      quiet()
    },
  )

  it('says so when it cannot look either, and finds out later', async () => {
    const { sent } = await show(card, (body, headers) => {
      state = () => reason(500, 'boom')
      return lost(body, headers)
    })
    await card.act()
    expect(said()).toHaveTextContent('we could not look either')
    state = card.after
    await click('Check again')
    quiet()
    expect(screen.getByText(found, { exact: false })).toBeInTheDocument()
    expect(sent()).toBe(1)
  })

  it('a refusal is told as before, with no doubt', async () => {
    const { sent } = await show(card, () => reason(429, 'rate_limited'))
    await card.act()
    quiet()
    expect(screen.getAllByRole('alert').map((one) => one.textContent).join()).toMatch(/too many|wait/i)
    expect(card.button()).toBeEnabled()
    expect(sent()).toBe(1)
  })
})

it('no answer is announced in the card that asked, and the page is still there', async () => {
  const card = CARDS[0]!
  await show(card, never)
  await card.act()
  await pass(ANSWER_TIMEOUT_MS)
  await settle()
  expect(box().closest('section')).toContainElement(screen.getByRole('heading', { name: en['devices.title'] }))
})

describe('one of the other devices', () => {
  const card = CARDS[0]!

  it('has the only button: this device is signed out as a sign-out, which orders the cookie', async () => {
    await show(card, never)
    expect(within(screen.getByTestId('devices')).getAllByRole('listitem')).toHaveLength(2)
    expect(within(screen.getByTestId('devices')).getAllByRole('button')).toHaveLength(1)
    expect(card.button().closest('li')).toHaveTextContent('Old phone')
  })

  it('that is gone already counts as signed out', async () => {
    await show(card, () => {
      state = card.after
      return json({ detail: 'Not Found' }, 404)
    })
    await card.act()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(within(screen.getByTestId('devices')).getAllByRole('listitem')).toHaveLength(1)
  })
})

it.each([
  ['the answer knows', () => ({ disconnected: true, link_may_remain: false }), false],
  ['the answer is lost', lost, true],
  ['it found no link to end', () => ({ disconnected: false, link_may_remain: false }), true],
] as [string, Handler, boolean][])("a player's link that is gone, when %s: whether it may still be listed there", async (_, handler, may) => {
  const card = CARDS.find((one) => one.name === 'disconnect the player')!
  await show(card, (body, headers) => {
    state = card.after
    return handler(body, headers)
  })
  await card.act()
  expect(document.body).toHaveTextContent(en['player.disconnected'])
  expect(document.body.textContent.includes(en['player.linkMayRemain'])).toBe(may)
})

describe('renaming a passkey that was removed elsewhere meanwhile', () => {
  const card = CARDS.find((one) => one.name === 'rename a passkey')!

  it.each([
    ['no answer', lost],
    ['the answer that it is gone', () => json({ detail: 'Not Found' }, 404)],
  ] as [string, Handler][])('says that it is no longer there, after %s', async (_, handler) => {
    const { sent } = await show(card, (body, headers) => {
      state = keys()
      return handler(body, headers)
    })
    await card.act()
    quiet()
    expect(screen.getByText(en['passkey.gone'])).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/had not gone through|went through/)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Rename Work laptop' })).toBeNull()
    expect(sent()).toBe(1)
  })
})
