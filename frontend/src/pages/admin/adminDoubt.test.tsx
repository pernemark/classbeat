import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { json, reason, type Handler } from '../../test/fakeApi'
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
