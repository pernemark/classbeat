import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { goTo, heldSession } from '../../test/adminLeaving'
import { PLAN_FREE, SIGNED_IN, json, reason, type Handler } from '../../test/fakeApi'
import { firstThen, later, lost, open, pass, settle } from '../../test/openApp'

// #1651, AC2: an order with no answer never leads to a second one. The billing is read first; the same
// order keeps its key, which the server carries out once; and where it may be charged before the plan
// shows it (an upgrade at Paddle), nothing can be ordered at all until it does.

const goToProvider = vi.hoisted(() => vi.fn<(url: string) => void>())
vi.mock('../../lib/navigation', () => ({ goToProvider }))

const CHECKOUT = 'POST /api/account/billing/checkout'
const CHANGE = 'POST /api/account/billing/change'
const offer = (plan: string, name: string, action: string, charge: number) => ({
  plan, name, price_minor: 2900, currency: 'USD', action, charge_minor: charge, reason: null,
})
const billing = (subscription: object | null, ...offers: object[]) => ({ can_buy: true, subscription, offers })
const sub = (more: object = {}) => ({
  plan: 'instructor', provider: 'dummy', status: 'active', period_start: '2026-11-15T00:00:00Z',
  period_end: '2026-12-15T00:00:00Z', next_plan: null, cancel_at_end: false, ...more,
})
const NONE = billing(null, offer('instructor', 'Individual', 'buy', 900), offer('pro', 'Professional', 'buy', 2900))
const BOUGHT = billing(sub(), offer('pro', 'Professional', 'upgrade', 1234))
const PADDLE = billing(sub({ provider: 'fake_paddle' }), offer('pro', 'Professional', 'upgrade', 1234))
const UPGRADED = billing(sub({ provider: 'fake_paddle', plan: 'pro' }))
const CANCELLED = billing(sub({ cancel_at_end: true }), offer('instructor', 'Individual', 'resume', 0))

const PAY = `${window.location.origin}/fake-paddle/checkout/txn_1`

let state: Handler | object
async function show(before: object, routes: Record<string, Handler | object>) {
  state = before
  const api = await open('/en/account#plan', {
    'GET /api/auth/oauth/providers': { providers: [] },
    'GET /api/auth/session': SIGNED_IN,
    'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
    'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
    'GET /api/account/plan': PLAN_FREE,
    'GET /api/account/billing': (body: unknown, headers: Headers) => (typeof state === 'function' ? (state as Handler)(body, headers) : state),
    ...routes,
  })
  return (route: string) => api.to('POST', route.slice(5))
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })
async function click(name: string | RegExp) {
  fireEvent.click(button(name))
  await settle()
}
const box = () => screen.getByTestId('unknown-outcome')
const keyOf = (call: { headers: Headers } | undefined) => call?.headers.get('Idempotency-Key')

beforeEach(() => {
  vi.useFakeTimers()
  goToProvider.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('an order that waits for the session read before it', () => {
  const ordered = async (leave: () => Promise<void>) => {
    const session = heldSession(SIGNED_IN)
    const sent = await show(NONE, { [CHECKOUT]: BOUGHT, 'GET /api/auth/session': session.route })
    await click('Buy Individual')
    session.hold()
    await click('Confirm')
    expect(sent(CHECKOUT)).toHaveLength(0)
    await leave()
    await session.give()
    await settle()
    return sent(CHECKOUT).length
  }

  it('is placed when the page stays', async () => {
    expect(await ordered(() => Promise.resolve())).toBe(1)
    expect(screen.getByText('Done. Your plan is now Individual.')).toBeInTheDocument()
  })

  it('is not placed when the page is left', async () => {
    expect(await ordered(() => goTo('/en/nowhere'))).toBe(0)
  })

  it('is not placed when another part of the account page is opened: its key is gone by then', async () => {
    expect(await ordered(async () => {
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Appearance' }))
      await settle()
      expect(screen.queryByTestId('plan-options')).toBeNull()
    })).toBe(0)
  })
})

describe('a buy with no answer', () => {
  it('orders nothing more while the answer can come, and shows the plan when it does', async () => {
    const answer = later()
    const sent = await show(NONE, { [CHECKOUT]: answer.handler })
    await click('Buy Individual')
    await click('Confirm')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(box()).toHaveTextContent('the change had not gone through, but it still can')
    for (const name of ['Confirm', 'Go back', 'Buy Individual', 'Buy Professional']) expect(button(name)).toBeDisabled()
    state = BOUGHT
    await answer.give(BOUGHT)
    expect(screen.getByText('Done. Your plan is now Individual.')).toBeInTheDocument()
    expect(sent(CHECKOUT)).toHaveLength(1)
  })

  it.each([['a broken connection', lost], ['an answer it cannot read', () => ({ odd: true })], ['a 500', () => reason(500, 'boom')]] as [string, Handler][])(
    'after %s it reads the billing first; bought means done',
    async (_, handler) => {
      const sent = await show(NONE, {
        [CHECKOUT]: (body, headers) => {
          state = BOUGHT
          return handler(body, headers)
        },
      })
      await click('Buy Individual')
      await click('Confirm')
      expect(screen.getByText('Done. Your plan is now Individual.')).toBeInTheDocument()
      expect(screen.queryByTestId('unknown-outcome')).toBeNull()
      expect(screen.queryByTestId('offer-confirm')).toBeNull()
      expect(sent(CHECKOUT)).toHaveLength(1)
    },
  )

  it('not bought means the same order again, with the same key, also after going back', async () => {
    const sent = await show(NONE, { [CHECKOUT]: firstThen(lost, firstThen(() => json({}, 502), BOUGHT)) })
    await click('Buy Individual')
    await click('Confirm')
    expect(box()).toHaveTextContent('it stays the same order, so you do not pay twice')
    await click('Confirm')
    await click('Go back')
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await click('Buy Individual')
    await click('Confirm')
    const [first, second, third] = sent(CHECKOUT)
    expect(keyOf(first)).toMatch(/.{16}/)
    expect(keyOf(second)).toBe(keyOf(first))
    expect(keyOf(third)).toBe(keyOf(first))
    expect(screen.getByText('Done. Your plan is now Individual.')).toBeInTheDocument()
  })

  it('cannot be ordered again while the billing cannot be read', async () => {
    const sent = await show(NONE, {
      [CHECKOUT]: (body, headers) => {
        state = () => reason(500, 'boom')
        return lost(body, headers)
      },
    })
    await click('Buy Individual')
    await click('Confirm')
    expect(box()).toHaveTextContent('we could not look either')
    expect(button('Confirm')).toBeDisabled()
    state = NONE
    await click('Check again')
    expect(button('Confirm')).toBeEnabled()
    expect(sent(CHECKOUT)).toHaveLength(1)
  })

  it('at Paddle over a test subscription of the same plan is not taken for done', async () => {
    const over = billing(sub(), offer('instructor', 'Individual', 'buy', 2900))
    const sent = await show(over, { [CHECKOUT]: lost })
    await click('Buy Individual')
    await click('Confirm')
    expect(box()).toHaveTextContent('When we looked just now, your plan had not changed.')
    expect(document.body).not.toHaveTextContent('Done.')
    state = billing(sub({ provider: 'fake_paddle' }))
    await click('Check again')
    expect(screen.getByText('Done. Your plan is now Individual.')).toBeInTheDocument()
    expect(sent(CHECKOUT)).toHaveLength(1)
  })

  it('a late answer that leads to the payment page says nothing of a plan that changed', async () => {
    const answer = later()
    await show(NONE, { [CHECKOUT]: answer.handler })
    await click('Buy Individual')
    await click('Confirm')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    await answer.give({ ...NONE, checkout_url: PAY })
    expect(goToProvider).toHaveBeenCalledExactlyOnceWith(PAY)
    expect(document.body).not.toHaveTextContent(/It went through after all|Done\./)
  })
})

describe('an upgrade that is charged before the plan shows it', () => {
  it.each([['late', true], ['lost', false]])('%s: it offers no other order until the plan is seen to have changed', async (_, late) => {
    const sent = await show(PADDLE, { [CHECKOUT]: late ? later().handler : lost })
    await click('Upgrade to Professional')
    await click('Confirm')
    if (late) await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(box()).toHaveTextContent('The payment may still be on its way, so do not order again.')
    const shut = () => {
      const all = within(screen.getByTestId('plan-options')).getAllByRole('button').filter((one) => one.textContent !== 'Check again')
      expect(all.length).toBeGreaterThan(2)
      for (const one of all) expect(one).toBeDisabled()
    }
    shut()
    await click('Check again')
    shut()
    state = UPGRADED
    await click('Check again')
    expect(screen.getByText('Done. Your plan is now Professional.')).toBeInTheDocument()
    expect(sent(CHECKOUT)).toHaveLength(1)
  })
})

it('a cancel with no answer is found in the subscription', async () => {
  const sent = await show(BOUGHT, {
    [CHANGE]: (body, headers) => {
      state = CANCELLED
      return lost(body, headers)
    },
  })
  await click('Cancel subscription')
  await click('Confirm')
  expect(screen.getByText('Done. The change takes effect when your period ends.')).toBeInTheDocument()
  expect(sent(CHANGE)).toHaveLength(1)
})

it('a refusal that comes after the change was found leaves the key of the next order alone', async () => {
  const answer = later()
  const sent = await show(BOUGHT, { [CHANGE]: answer.handler })
  await click('Cancel subscription')
  await click('Confirm')
  state = CANCELLED
  await pass(ANSWER_TIMEOUT_MS)
  await settle()
  expect(screen.getByText('Done. The change takes effect when your period ends.')).toBeInTheDocument()
  await click(/^Keep|^Resume/)
  await click('Confirm')
  await answer.give(reason(409, 'x'), 0)
  await answer.give(Promise.reject(new TypeError('Failed to fetch')), 1)
  await click('Confirm')
  const [, second, third] = sent(CHANGE)
  expect(keyOf(second)).toMatch(/.{16}/)
  expect(keyOf(third)).toBe(keyOf(second))
})

it.each([
  ['redeem', 'already_redeemed', 'The code is redeemed.'],
  ['trial', 'trial_used', 'Your trial has started.'],
])('%s: "%s" after a lost answer is that very send, and alone it is a refusal', async (what, why, done) => {
  const route = `POST /api/account/${what}`
  const act = async () => {
    if (what === 'trial') return click('Start 14-day trial')
    fireEvent.change(screen.getByLabelText('Redeem a code'), { target: { value: 'GIFT-1' } })
    await click('Redeem')
  }
  await show(NONE, {
    'GET /api/account/plan': { ...PLAN_FREE, trial: { plan: 'instructor', days: 14 } },
    [route]: firstThen(() => reason(409, why), firstThen(lost, () => reason(409, why))),
  })
  await act()
  expect(screen.queryByText(done)).toBeNull()
  expect(screen.getByRole('alert')).toBeInTheDocument()
  await act()
  await act()
  expect(screen.getByText(done)).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
})
