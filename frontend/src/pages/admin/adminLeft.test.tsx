import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enterCode, goTo, leave, leaveDuring, pressAndLeave, WAITS, type Press } from '../../test/adminLeaving'
import {
  ADMIN, BASE, CODES, ENTITLEMENT, INVITES, PENDING_LOOK, PENDING_PAGE, REQUESTS, USER, USER_PATH,
  codes, detail, invites, mail, queue, request, settings,
} from '../../test/adminNoAnswerData'
import { json, reason, type Handler } from '../../test/fakeApi'
import { firstThen, later, lost, open, pass, settle } from '../../test/openApp'
import { ADMIN_TEXTS } from './noAnswerTexts'

const reloadPage = vi.hoisted(() => vi.fn())
vi.mock('../../lib/reloadPage', () => ({ reloadPage }))

// A press has to wait before its request goes out: for a look at an earlier one, for the admin's code, for
// the session read before every write. A form that was closed, replaced or left meanwhile sends nothing
// (`useAdminSend`; #1652, second review of #1691). The changes that can be read back are in adminNoAnswer.test.tsx.

const named = (name: string) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement
const click = async (name: string) => {
  fireEvent.click(named(name))
  await settle()
}
const fill = async (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await settle()
}
const NOTE = 'Note (optional, admins only)'
const GRANTS = `${USER_PATH}/entitlements`
const PAGE = `/admin/users/${USER}`
const row = (id: string, note: string | null) => ({ ...ENTITLEMENT, id, plan_id: 'instructor', note })

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const openDelete = async () => {
  await click('Delete account')
  await fill('Email', 'rider@example.test')
  await click('Delete for good')
}
const waiting = queue(request('r1', 'eve@example.test'), request('r2', 'mo@example.test'))
const openApproval = async (nth: number) => {
  fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[nth] as HTMLElement)
  await settle()
}
const lists = { [`GET ${INVITES}`]: invites(), [`GET ${CODES}`]: codes() }
const makeCode = async () => {
  await fill('Label', 'Press')
  await fill('Can be redeemed until', '2027-01-01')
  await click('Create redeem code')
}
const GRANT: Press & { name: string } = {
  name: 'grant', url: PAGE, write: `POST ${GRANTS}`, routes: { [`GET ${USER_PATH}`]: detail() }, act: () => click('Grant'),
}
const DELETE: Press & { name: string } = {
  name: 'delete an account', url: PAGE, write: `DELETE ${USER_PATH}`, routes: { [`GET ${USER_PATH}`]: detail() }, act: openDelete,
}
const APPROVE: Press & { name: string } = {
  name: 'approve a request', url: '/admin/invite-requests', write: `POST ${REQUESTS}/r1/approve`,
  routes: { 'GET /api/admin/settings': settings(), [`GET ${PENDING_PAGE}`]: waiting, [`GET ${PENDING_LOOK}`]: waiting },
  act: async () => {
    await openApproval(0)
    await click('Approve and create code')
  },
}
const PRESSES = [
  GRANT,
  DELETE,
  APPROVE,
  { name: 'create an invite', url: '/admin/codes', write: 'POST /api/admin/invites', routes: lists, act: () => click('Create invite') },
  { name: 'create a redeem code', url: '/admin/codes', write: 'POST /api/admin/redeem-codes', routes: lists, act: makeCode },
  {
    name: 'send a test mail', url: '/admin/mail', write: 'POST /api/admin/mail/weekly_news/test',
    routes: { 'GET /api/admin/mail': mail() }, act: () => click('Send test to me'),
  },
]

describe.each(PRESSES)('$name, when the page is left', (press) => {
  it.each(WAITS)('sends nothing more, left during %s', async (wait) => {
    await leaveDuring(wait, press)
  })
})

describe('a form that stays', () => {
  it.each(WAITS)('is sent after %s', async (wait) => {
    const { before, sent } = await pressAndLeave(wait, GRANT, async () => {
      if (wait === 'the question for the code') await enterCode()
    })
    if (wait === 'an answer that asks for a code') await enterCode()
    expect(sent()).toBe(before + 1)
  })
})

describe('a form closed while its page stays', () => {
  const escape = async () => {
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await settle()
  }
  // The code prompt lies over the page, so nothing under it can be closed: the first two waits only.
  const EARLY = WAITS.slice(0, 2)

  it.each(EARLY)('deletes nothing, closed during %s, and can be opened and sent again', async (wait) => {
    await leaveDuring(wait, DELETE, escape)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await click('Delete account')
    await fill('Email', 'rider@example.test')
    expect(named('Delete for good')).toBeEnabled()
  })

  it.each(EARLY)('approves nothing, cancelled during %s', async (wait) => {
    await leaveDuring(wait, APPROVE, () => click('Cancel'))
  })

  it.each(EARLY)('approves nothing when another request took its place during %s', async (wait) => {
    await leaveDuring(wait, APPROVE, () => openApproval(1))
    expect(screen.getByRole('heading', { name: 'Approve mo@example.test' })).toBeInTheDocument()
    expect(named('Approve and create code')).toBeEnabled()
  })
})

/** A server that stores what it is sent, except the first grant, which is lost on the way. */
async function lostGrant(more: Record<string, Handler | object> = {}) {
  const rows: object[] = []
  let read: Handler = () => detail({ entitlements: [...rows] })
  let tries = 0
  const api = await open(PAGE, {
    ...BASE,
    [`GET ${USER_PATH}`]: (body: unknown, headers: Headers) => read(body, headers),
    [`POST ${GRANTS}`]: (body: unknown, headers: Headers) => {
      if (tries++ === 0) return lost(body, headers)
      const made = row(`e${String(tries)}`, (body as { note?: string }).note ?? null)
      rows.push(made)
      return json(made, 201)
    },
    ...more,
  })
  await click('Grant')
  /** The next reads are held (`give`), until `free`. */
  const hold = () => {
    const held = later()
    const usual = read
    read = held.handler
    return { ...held, free: () => { read = usual } }
  }
  return { api, rows, hold, answer: (next: Handler) => { read = next }, sent: () => api.to('POST', GRANTS).length }
}

describe('a grant that looks for an earlier one first', () => {
  it('is not sent when the page is left during the look, now or later', async () => {
    const { hold, sent } = await lostGrant()
    const look = hold()
    await click('Grant')
    await leave()
    await look.give(detail())
    expect(sent()).toBe(1)
    look.free()
    await goTo(PAGE)
    expect(sent()).toBe(1)
  })

  it('gives one grant when the admin leaves during the look, comes back and grants again', async () => {
    const { hold, sent, rows } = await lostGrant()
    const look = hold()
    await click('Grant')
    await leave()
    look.free()
    await goTo(PAGE)
    await click('Grant')
    await look.give(detail()) // read before that grant
    expect(rows).toHaveLength(1)
    expect(sent()).toBe(2)
  })

  it('is never sent for the user whose page was opened meanwhile, nor for its own', async () => {
    const OTHER = '99999999-2222-3333-4444-555555555555'
    const others = `/api/admin/users/${OTHER}`
    const { api, hold, sent } = await lostGrant({
      [`GET ${others}`]: detail({ id: OTHER, email: 'other@example.test' }),
      [`POST ${others}/entitlements`]: () => json(row('o1', null), 201),
    })
    await fill(NOTE, 'for the first')
    const look = hold()
    await click('Grant')
    await goTo(`/admin/users/${OTHER}`)
    await look.give(detail())
    expect(screen.getByText('other@example.test')).toBeInTheDocument()
    expect(sent()).toBe(1)
    expect(api.to('POST', `${others}/entitlements`)).toHaveLength(0)
    // The form of the new page is its own: nothing typed or in doubt comes along.
    expect(screen.getByLabelText(NOTE)).toHaveValue('')
    await click('Grant')
    expect(api.to('POST', `${others}/entitlements`).map((call) => call.body)).toEqual([{ features: [], plan_id: 'instructor' }])
    expect(sent()).toBe(1)
  })

  it('is not sent once another admin is signed in', async () => {
    reloadPage.mockClear()
    let who: object = ADMIN
    const { answer, hold, sent } = await lostGrant({
      'GET /api/auth/session': () => who,
      [`POST ${USER_PATH}/disable`]: lost,
    })
    const look = hold()
    await click('Grant')
    // The page learns of it by the look after another change.
    who = { ...ADMIN, user: { ...ADMIN.user, id: 'u2', email: 'bo@example.test' } }
    let refused = 0
    answer(() => (refused++ < 2 ? reason(401, 'not_authenticated') : detail()))
    await click('Disable account')
    expect(reloadPage).toHaveBeenCalledOnce()
    await look.give(detail())
    expect(sent()).toBe(1)
  })

  it('reports an entitlement once, though the same grant was lost twice', async () => {
    let tries = 0
    let rows: object[] = []
    const api = await open(PAGE, {
      ...BASE,
      [`GET ${USER_PATH}`]: () => detail({ entitlements: rows }),
      [`POST ${GRANTS}`]: (body: unknown, headers: Headers) => {
        tries += 1
        if (tries === 2) rows = [row('e9', null)]
        return tries <= 2 ? lost(body, headers) : json(row('e10', 'other'), 201)
      },
    })
    await click('Grant')
    await click('Grant') // lost too, and found by the look after it
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await fill(NOTE, 'other')
    await click('Grant')
    expect(api.to('POST', GRANTS)).toHaveLength(3)
    expect(screen.queryByText(ADMIN_TEXTS['unknown.admin.grant.there'])).toBeNull()
  })

  it('still reports the second of two that both arrived', async () => {
    let rows: object[] = []
    const api = await open(PAGE, { ...BASE, [`GET ${USER_PATH}`]: () => detail({ entitlements: rows }), [`POST ${GRANTS}`]: lost })
    await click('Grant')
    await click('Grant')
    rows = [row('e8', null), row('e9', null)]
    await click('Check again') // the second one: done
    await fill(NOTE, 'other')
    await click('Grant')
    expect(api.to('POST', GRANTS)).toHaveLength(2)
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.grant.there'])).toBeInTheDocument()
  })

  it('stays in doubt after another grant was refused', async () => {
    let tries = 0
    let rows: object[] = []
    const api = await open(PAGE, {
      ...BASE,
      [`GET ${USER_PATH}`]: () => detail({ entitlements: rows }),
      [`POST ${GRANTS}`]: (body: unknown, headers: Headers) => (tries++ === 0 ? lost(body, headers) : reason(404, 'not_found')),
    })
    await click('Grant')
    await fill(NOTE, 'refused')
    await click('Grant')
    expect(api.to('POST', GRANTS)).toHaveLength(2)
    rows = [row('e9', null)]
    await fill(NOTE, 'third')
    await click('Grant')
    expect(api.to('POST', GRANTS)).toHaveLength(2)
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.grant.there'])).toBeInTheDocument()
  })
})

describe('a code that looks for an earlier one first', () => {
  it.each([
    ['invite', 'POST /api/admin/invites', INVITES, 'Create invite', () => click('Create invite'), invites()],
    ['redeem code', 'POST /api/admin/redeem-codes', CODES, 'Create redeem code', makeCode, codes()],
  ] as const)('is not made when the page is left during the look (%s)', async (_, write, list, button, press, none) => {
    const held = later()
    let holding = false
    const api = await open('/admin/codes', {
      ...BASE,
      ...lists,
      [`GET ${list}`]: (body: unknown, headers: Headers) => (holding ? held.handler(body, headers) : none),
      [write]: lost,
    })
    await press()
    holding = true
    await click(button)
    await leave()
    await held.give(none)
    expect(api.to('POST', write.slice(5))).toHaveLength(1)
  })
})

describe('where the focus goes when the prompt for the code closes', () => {
  const ask = async (then: Handler | object = {}) => {
    const write = firstThen(reason(403, 'stepup_required'), then)
    await open(PAGE, { ...BASE, ...GRANT.routes, 'POST /api/auth/mfa/stepup': { ok: true }, [GRANT.write]: write })
    const button = named('Grant')
    button.focus()
    fireEvent.click(button)
    button.blur() // a browser takes the focus from a button that is switched off; jsdom does not
    await settle()
    expect(screen.getByRole('dialog', { name: 'Enter a two-factor code' })).toBeInTheDocument()
  }

  it('Cancel: to the button that asked', async () => {
    await ask()
    await click('Cancel')
    expect(named('Grant')).toHaveFocus()
  })

  it('the code was right, and the write still runs: not to the main region, so that its notice can take it', async () => {
    const write = later()
    await ask(write.handler)
    await enterCode()
    await pass(1200) // longer than after a cancel
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('main')).not.toHaveFocus()
    await write.give(reason(409, 'stop'))
  })

  it('the page was left: to the main region', async () => {
    await ask()
    await leave()
    expect(screen.getByRole('main')).toHaveFocus()
  })
})
