import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { json, reason, type Handler } from '../../test/fakeApi'
import { enterCode } from '../../test/adminLeaving'
import { later, lost, open, pass, settle } from '../../test/openApp'
import {
  BASE, CODES, ENTITLEMENT, INVITES, PENDING_LOOK, PENDING_PAGE, REQUESTS, USER, USER_PATH,
  codes, detail, invite, invites, queue, redeemCode, request, settings,
} from '../../test/adminNoAnswerData'
import { ADMIN_TEXTS, adminText } from './noAnswerTexts'

// What a later answer, an edited form or a moved list must not undo: a code shown once stays on the
// screen, and a doubt outlives what was typed or paged since (#1652, review of #1691).

const named = (name: string) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement
const click = async (name: string) => {
  fireEvent.click(named(name))
  await settle()
}
const fill = async (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await settle()
}
const said = () => within(screen.getByTestId('unknown-outcome')).getByRole('alert')
const late = async () => {
  await pass(ANSWER_TIMEOUT_MS)
  await settle()
}
const shown = () => screen.queryAllByTestId('one-time-code').map((box) => box.textContent)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('a code shown once', () => {
  it('stays on the Codes page when a late one arrives', async () => {
    const held = later()
    await open('/admin/codes', {
      ...BASE,
      [`GET ${INVITES}`]: invites(),
      [`GET ${CODES}`]: codes(),
      'POST /api/admin/invites': () => json({ code: 'FIRST-CODE', invite: invite('i1') }, 201),
      'POST /api/admin/redeem-codes': held.handler,
    })
    await click('Create invite')
    await fill('Label', 'Press')
    await fill('Can be redeemed until', '2027-01-01')
    await click('Create redeem code')
    await late()
    await held.give(json({ code: 'SECOND-CODE', redeem_code: redeemCode('c1', 'Press') }, 201))
    expect(shown()).toHaveLength(2)
    expect(shown().join()).toContain('FIRST-CODE')
    expect(shown().join()).toContain('SECOND-CODE')
  })

  it('stays on the invite requests page, with its own delivery note, when a late one arrives', async () => {
    const held = later()
    const waiting = queue(request('r1', 'eve@example.test'), request('r2', 'mo@example.test'))
    const issued = (code: string, id: string, email: string, mail: string) =>
      json({ code, request: { ...request(id, email), state: 'issued' }, email: mail }, 201)
    await open('/admin/invite-requests', {
      ...BASE,
      'GET /api/admin/settings': settings(),
      [`GET ${PENDING_PAGE}`]: waiting,
      [`GET ${PENDING_LOOK}`]: waiting,
      [`POST ${REQUESTS}/r1/approve`]: () => issued('FIRST-CODE', 'r1', 'eve@example.test', 'not_requested'),
      [`POST ${REQUESTS}/r2/approve`]: held.handler,
    })
    const approve = async (row: number) => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[row] as HTMLElement)
      await settle()
      await click('Approve and create code')
    }
    await approve(0)
    await approve(1)
    await late()
    await held.give(issued('SECOND-CODE', 'r2', 'mo@example.test', 'queued'))
    const [newer, older] = shown()
    expect(newer).toContain('SECOND-CODE')
    expect(newer).toContain('also being emailed to mo@example.test')
    expect(older).toContain('FIRST-CODE')
    expect(older).toContain('Send this code to eve@example.test yourself')
  })
})

describe('a grant with no answer', () => {
  const WRITE = `${USER_PATH}/entitlements`
  const first = { ...ENTITLEMENT, id: 'e9', plan_id: 'instructor', note: 'press' }
  const NOTE = 'Note (optional, admins only)'
  let rows: object[] = []

  async function show(write: Handler) {
    rows = []
    const api = await open(`/admin/users/${USER}`, { ...BASE, [`GET ${USER_PATH}`]: () => detail({ entitlements: rows }), [`POST ${WRITE}`]: write })
    await fill(NOTE, 'press')
    await click('Grant')
    return { sent: () => api.to('POST', WRITE).length }
  }

  it('is looked for before an edited grant too, which is then not sent and keeps its text', async () => {
    const { sent } = await show(lost)
    expect(said()).toHaveTextContent(adminText('unknown.admin.grant.lost'))
    await fill(NOTE, 'press, corrected')
    rows = [first]
    await click('Grant')
    expect(sent()).toBe(1)
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.grant.there'])).toBeInTheDocument()
    expect(screen.getByLabelText(NOTE)).toHaveValue('press, corrected')
    await click('Grant')
    expect(sent()).toBe(2)
  })

  it('stays in doubt after another grant went through', async () => {
    let tries = 0
    const { sent } = await show((body, headers) =>
      tries++ === 0 ? lost(body, headers) : json({ ...first, id: 'e10', note: 'other' }, 201),
    )
    await fill(NOTE, 'other')
    await click('Grant')
    expect(sent()).toBe(2)
    rows = [first]
    await fill(NOTE, 'third')
    await click('Grant')
    expect(sent()).toBe(2)
  })

  it('does not take a grant made just before for the one it lost', async () => {
    // The list on screen is still the old one when the second is sent.
    let tries = 0
    const { sent } = await show((body, headers) => {
      if (tries++ === 0) return json(first, 201)
      rows = [first]
      return lost(body, headers)
    })
    await fill(NOTE, 'press')
    await click('Grant')
    expect(sent()).toBe(2)
    expect(said()).toHaveTextContent(adminText('unknown.admin.grant.lost'))
  })
})

describe('delete an account', () => {
  it('takes a first "not found" for a refusal, not for done', async () => {
    await open(`/admin/users/${USER}`, {
      ...BASE,
      [`GET ${USER_PATH}`]: detail(),
      [`DELETE ${USER_PATH}`]: () => reason(404, 'not_found'),
    })
    await click('Delete account')
    await fill('Email', 'rider@example.test')
    await click('Delete for good')
    expect(window.location.pathname).toBe(`/admin/users/${USER}`)
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeInTheDocument()
  })
})

describe('disabling a code, with the list on another page', () => {
  const PAGE2 = '/api/admin/invites?offset=50&limit=50'

  const held = later()

  it.each([
    ['moved to', false],
    ['pushed down to', true],
  ])('still finds the row when the list has %s the next page', async (_, pushed) => {
    let done = false
    await open('/admin/codes', {
      ...BASE,
      [`GET ${CODES}`]: codes(),
      [`GET ${INVITES}`]: () => ({ invites: [pushed && done ? invite('i2') : invite('i1', done ? 'expired' : 'active')], next_offset: 50 }),
      [`GET ${PAGE2}`]: () => ({ invites: [pushed ? invite('i1', done ? 'expired' : 'active') : invite('i3')], next_offset: null }),
      'POST /api/admin/invites/i1/disable': held.handler,
    })
    await click('Disable')
    if (!pushed) await click('Older')
    done = true
    await late()
    // Found expired: done, and nothing left to say.
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })
})

describe('creating a code', () => {
  const made = (id: string) => json({ code: `CODE-${id}`, invite: invite(id) }, 201)

  it('claims nothing about a list that has not been answered for its newest page', async () => {
    const back = later()
    let first = true
    await open('/admin/codes', {
      ...BASE,
      [`GET ${CODES}`]: codes(),
      [`GET ${INVITES}`]: (body: unknown, headers: Headers) => {
        if (!first) return back.handler(body, headers)
        first = false
        return { invites: [invite('i1')], next_offset: 50 }
      },
      'GET /api/admin/invites?offset=50&limit=50': { invites: [invite('old')], next_offset: null },
      'POST /api/admin/invites': lost,
    })
    await click('Older')
    await click('Newest') // page 0 has not answered: the old page is still on screen
    await click('Create invite')
    // The list's read (held first) stays out; the look after the lost create is answered.
    await back.give({ invites: [invite('i9')], next_offset: 50 }, 1)
    expect(said()).toHaveTextContent(adminText('unknown.admin.invite.look.lost'))
  })

  it('does not take the one made just before for the one it lost', async () => {
    let rows = invites()
    let tries = 0
    const reload = later()
    let reads = 0
    await open('/admin/codes', {
      ...BASE,
      [`GET ${CODES}`]: codes(),
      // The list's own read after the first one is still out when the second is sent.
      [`GET ${INVITES}`]: (body: unknown, headers: Headers) => (reads++ === 1 ? reload.handler(body, headers) : rows),
      'POST /api/admin/invites': (body: unknown, headers: Headers) => {
        if (tries++ === 0) return made('i1')
        rows = invites(invite('i1'))
        return lost(body, headers)
      },
    })
    await click('Create invite')
    await click('Create invite')
    expect(said()).toHaveTextContent(adminText('unknown.admin.invite.not.lost'))
  })
})

describe.each([
  ['invite', 'POST /api/admin/invites', INVITES, 'Create invite', invites, (id: string) => invite(id)],
  ['code', 'POST /api/admin/redeem-codes', CODES, 'Create redeem code', codes, (id: string) => redeemCode(id, 'Press')],
] as const)('a lost %s, and a later press that sends nothing', (kind, write, list, button, page, row) => {
  let rows: object
  /** The first is lost; `next` answers the later ones. */
  async function show(next: Handler) {
    rows = page()
    let tries = 0
    const api = await open('/admin/codes', {
      ...BASE,
      [`GET ${INVITES}`]: invites(),
      [`GET ${CODES}`]: codes(),
      [`GET ${list}`]: () => rows,
      [write]: (body: unknown, headers: Headers) => (tries++ === 0 ? lost(body, headers) : next(body, headers)),
      'POST /api/auth/mfa/stepup': { ok: true },
    })
    await fill('Label', 'Press')
    await fill('Can be redeemed until', '2027-01-01')
    await click(button)
    return { sent: () => api.to('POST', write.slice(5)).length }
  }
  const asks: Handler = () => reason(403, 'stepup_required')
  const still = () => {
    expect(said()).toHaveTextContent(adminText(`unknown.admin.${kind}.not.lost`))
  }
  /** It arrived after all: the next press finds it. */
  const arrives = async (sent: () => number) => {
    const before = sent()
    rows = page(row('n1'))
    await click(button)
    expect(sent()).toBe(before)
    expect(said()).toHaveTextContent(adminText(`unknown.admin.${kind}.there.lost`))
  }

  it('stays in doubt, with its notice, when the later one is refused', async () => {
    const { sent } = await show(() => reason(429, 'rate_limited'))
    await click(button)
    expect(sent()).toBe(2)
    still()
    await arrives(sent)
  })

  it('stays so when the two-factor code is not given', async () => {
    const { sent } = await show(asks)
    await click(button)
    await click('Cancel')
    expect(sent()).toBe(2)
    still()
    await arrives(sent)
  })

  it('stays so when the later one is late, and then refused', async () => {
    const held = later()
    const { sent } = await show(held.handler)
    await click(button)
    await late()
    await held.give(reason(429, 'rate_limited'))
    still()
    await arrives(sent)
  })

  it('is looked for again after the code was asked for', async () => {
    const { sent } = await show(asks)
    await click(button)
    rows = page(row('n1'))
    await enterCode()
    expect(sent()).toBe(2)
    expect(said()).toHaveTextContent(adminText(`unknown.admin.${kind}.there.lost`))
  })

  it('keeps the notice that it is there when the press after it is refused', async () => {
    const { sent } = await show(() => reason(429, 'rate_limited'))
    await arrives(sent)
    await click(button)
    expect(sent()).toBe(2)
    expect(said()).toHaveTextContent(adminText(`unknown.admin.${kind}.there.lost`))
  })

  it('is still looked for after another one was made, which is not taken for it', async () => {
    const made = json(kind === 'invite' ? { code: 'NEW', invite: invite('m1') } : { code: 'NEW', redeem_code: redeemCode('m1', 'Press') }, 201)
    const { sent } = await show(() => {
      rows = page(row('m1'))
      return made
    })
    await click(button)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await fill('Label', 'Press')
    await click(button)
    expect(sent()).toBe(3)
    await fill('Label', 'Press')
    rows = page(row('n1'), row('m1'))
    await click(button)
    expect(sent()).toBe(3)
    expect(said()).toHaveTextContent(adminText(`unknown.admin.${kind}.there.lost`))
  })

  it('is reported once, though two were lost and one arrived', async () => {
    let tries = 0
    const { sent } = await show((body, headers) => {
      if (tries++ > 0) return reason(429, 'rate_limited')
      rows = page(row('n1'))
      return lost(body, headers)
    })
    await click(button)
    expect(said()).toHaveTextContent(adminText(`unknown.admin.${kind}.there.lost`))
    await click(button)
    expect(sent()).toBe(3)
  })
})

it('looks for every lost redeem code, not only the newest', async () => {
  let rows = codes()
  const api = await open('/admin/codes', {
    ...BASE,
    [`GET ${INVITES}`]: invites(),
    [`GET ${CODES}`]: () => rows,
    'POST /api/admin/redeem-codes': lost,
  })
  const press = async (label: string) => {
    await fill('Label', label)
    await click('Create redeem code')
  }
  await fill('Can be redeemed until', '2027-01-01')
  await press('A')
  await press('B')
  expect(api.to('POST', '/api/admin/redeem-codes')).toHaveLength(2)
  rows = codes(redeemCode('a1', 'A'))
  await press('A')
  expect(api.to('POST', '/api/admin/redeem-codes')).toHaveLength(2)
  expect(said()).toHaveTextContent(adminText('unknown.admin.code.there.lost'))
})

it('looks again for a lost invite when the one after it was late and then refused', async () => {
  const held = later()
  let rows = invites()
  let tries = 0
  await open('/admin/codes', {
    ...BASE,
    [`GET ${CODES}`]: codes(),
    [`GET ${INVITES}`]: () => rows,
    'POST /api/admin/invites': (body: unknown, headers: Headers) =>
      tries++ === 0 ? lost(body, headers) : held.handler(body, headers),
  })
  await click('Create invite')
  expect(said()).toHaveTextContent(adminText('unknown.admin.invite.not.lost'))
  await click('Create invite')
  rows = invites(invite('n1')) // the first one, after all
  await late()
  await held.give(reason(429, 'rate_limited'))
  expect(said()).toHaveTextContent(adminText('unknown.admin.invite.there.lost'))
})

describe('an invite that was late, and then not carried out, is not looked for', () => {
  it.each([
    ['refused', () => reason(429, 'rate_limited'), () => click('Create invite')],
    ['asked for a code', () => reason(403, 'stepup_required'), () => enterCode()],
  ])('%s', async (_, answer, again) => {
    const held = later()
    let rows = invites()
    let tries = 0
    const api = await open('/admin/codes', {
      ...BASE,
      [`GET ${CODES}`]: codes(),
      [`GET ${INVITES}`]: () => rows,
      'POST /api/admin/invites': (body: unknown, headers: Headers) =>
        tries++ === 0 ? held.handler(body, headers) : json({ code: 'NEW', invite: invite('m1') }, 201),
      'POST /api/auth/mfa/stepup': { ok: true },
    })
    await click('Create invite')
    await late()
    await held.give(answer())
    rows = invites(invite('someone-else')) // another admin's
    await again()
    expect(api.to('POST', '/api/admin/invites')).toHaveLength(2)
    expect(screen.getByText('NEW')).toBeInTheDocument()
  })
})

it('does not take the row reported for one lost invite for the next one it loses', async () => {
  const reload = later()
  let reads = 0
  let rows = invites()
  await open('/admin/codes', {
    ...BASE,
    [`GET ${CODES}`]: codes(),
    // The page, the look, and then the list's own read: still out when the second is sent.
    [`GET ${INVITES}`]: (body: unknown, headers: Headers) => (reads++ === 2 ? reload.handler(body, headers) : rows),
    'POST /api/admin/invites': (body: unknown, headers: Headers) => {
      rows = invites(invite('n1'))
      return lost(body, headers)
    },
  })
  await click('Create invite')
  expect(said()).toHaveTextContent(adminText('unknown.admin.invite.there.lost'))
  await click('Create invite')
  expect(said()).toHaveTextContent(adminText('unknown.admin.invite.not.lost'))
})

describe('a lost approval', () => {
  it.each([
    ['refused', () => Promise.resolve(), () => reason(429, 'rate_limited')],
    ['cancelled before it could ask for a code', () => click('Cancel'), () => reason(403, 'stepup_required')],
  ])('keeps its notice, about its own request, when the approval of another is %s', async (_, meanwhile, answer) => {
    const held = later()
    const waiting = queue(request('r1', 'eve@example.test'), request('r2', 'mo@example.test'))
    const api = await open('/admin/invite-requests', {
      ...BASE,
      'GET /api/admin/settings': settings(),
      [`GET ${PENDING_PAGE}`]: waiting,
      [`GET ${PENDING_LOOK}`]: () => waiting,
      [`POST ${REQUESTS}/r1/approve`]: lost,
      [`POST ${REQUESTS}/r2/approve`]: held.handler,
    })
    const approve = async (row: number) => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[row] as HTMLElement)
      await settle()
      await click('Approve and create code')
    }
    await approve(0)
    await approve(1)
    await late()
    expect(said()).toHaveTextContent('mo@example.test')
    await meanwhile()
    await held.give(answer())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(said()).toHaveTextContent(adminText('unknown.admin.approve.not.lost', { email: 'eve@example.test' }))
    expect(api.to('POST', `${REQUESTS}/r2/approve`)).toHaveLength(1)
  })
})
