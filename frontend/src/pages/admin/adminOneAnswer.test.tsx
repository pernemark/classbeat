import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { en } from '../../i18n/en'
import { json, reason, type Handler } from '../../test/fakeApi'
import { ADMIN_TEXTS, adminText, type AdminTextKey } from './noAnswerTexts'
import { later, lost, never, open, pass, settle } from '../../test/openApp'
import {
  BASE, CODES, ENTITLEMENT, INVITES, PENDING_LOOK, PENDING_PAGE, REQUESTS, USER, USER_PATH,
  codes, detail, invite, invites, mail, queue, redeemCode, request, settings,
} from '../../test/adminNoAnswerData'

// #1652, part admin: the admin writes whose second send would act twice, or whose answer exists only
// once (a new code). What the server does: backend/src/classbeat/admin/{codes,invite_requests,users,mail}.py.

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
const quiet = () => {
  expect(screen.queryByTestId('unknown-outcome')).toBeNull()
}
const text = (key: AdminTextKey, params: Record<string, string> = {}) => adminText(key, params)
const late = async () => {
  await pass(ANSWER_TIMEOUT_MS)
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

interface Make {
  name: string
  kind: 'invite' | 'code'
  write: string
  read: string
  button: string
  act: () => Promise<void>
  none: object
  one: object
  made: object
}
const MAKES: Make[] = [
  {
    name: 'create an invite', kind: 'invite', write: 'POST /api/admin/invites', read: `GET ${INVITES}`, button: 'Create invite',
    act: () => click('Create invite'), none: invites(), one: invites(invite('i9')),
    made: { code: 'THE-NEW-CODE', invite: invite('i9') },
  },
  {
    name: 'create a redeem code', kind: 'code', write: 'POST /api/admin/redeem-codes', read: `GET ${CODES}`, button: 'Create redeem code',
    act: async () => {
      await fill('Label', 'Press')
      await fill('Can be redeemed until', '2027-01-01')
      await click('Create redeem code')
    },
    none: codes(), one: codes(redeemCode('c9', 'Press')),
    made: { code: 'THE-NEW-CODE', redeem_code: redeemCode('c9', 'Press') },
  },
]

describe.each(MAKES)('$name, with no answer', (make) => {
  let state: object | Handler
  async function show(write: Handler) {
    state = make.none
    const api = await open('/admin/codes', {
      ...BASE,
      [`GET ${INVITES}`]: invites(),
      [`GET ${CODES}`]: codes(),
      [make.read]: (body: unknown, headers: Headers) => (typeof state === 'function' ? (state as Handler)(body, headers) : state),
      [make.write]: write,
    })
    const path = make.write.split(' ')[1] as string
    return { sent: () => api.to('POST', path).length }
  }

  it('shows the code of an answer that comes late, though the new row is listed already', async () => {
    const held = later()
    const { sent } = await show(held.handler)
    await make.act()
    state = make.one
    await late()
    expect(said()).toHaveTextContent(text(`unknown.admin.${make.kind}.there.late`))
    expect(named(make.button)).toBeDisabled()
    await held.give(make.made)
    expect(screen.getByTestId('one-time-code')).toHaveTextContent('THE-NEW-CODE')
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.came'])).toBeInTheDocument()
    quiet()
    expect(sent()).toBe(1)
  })

  it('says, when lost, that the row is there and its code is gone', async () => {
    const { sent } = await show((body, headers) => {
      state = make.one
      return lost(body, headers)
    })
    await make.act()
    expect(said()).toHaveTextContent(text(`unknown.admin.${make.kind}.there.lost`))
    expect(screen.queryByTestId('one-time-code')).toBeNull()
    expect(sent()).toBe(1)
  })

  it('claims nothing about the list when there was none to compare with', async () => {
    state = () => reason(500, 'oops')
    await open('/admin/codes', {
      ...BASE,
      [`GET ${INVITES}`]: invites(),
      [`GET ${CODES}`]: codes(),
      [make.read]: (body: unknown, headers: Headers) => (typeof state === 'function' ? (state as Handler)(body, headers) : state),
      [make.write]: (body: unknown, headers: Headers) => {
        state = make.one
        return lost(body, headers)
      },
    })
    await make.act()
    expect(said()).toHaveTextContent(text(`unknown.admin.${make.kind}.look.lost`))
  })

  it('looks once more before a second send, and sends nothing when the first one has arrived', async () => {
    const { sent } = await show(lost)
    await make.act()
    expect(said()).toHaveTextContent(text(`unknown.admin.${make.kind}.not.lost`))
    state = make.one
    await click(make.button)
    expect(sent()).toBe(1)
    expect(said()).toHaveTextContent(text(`unknown.admin.${make.kind}.there.lost`))
  })

  it('sends again when there is still nothing new', async () => {
    let tries = 0
    const { sent } = await show((body, headers) => (tries++ === 0 ? lost(body, headers) : make.made))
    await make.act()
    await click(make.button)
    expect(sent()).toBe(2)
    expect(screen.getByTestId('one-time-code')).toHaveTextContent('THE-NEW-CODE')
    quiet()
  })

  it('offers no second one while it cannot look', async () => {
    const { sent } = await show((body, headers) => {
      state = () => reason(500, 'oops')
      return lost(body, headers)
    })
    await make.act()
    expect(said()).toHaveTextContent('we could not look either')
    expect(named(make.button)).toBeDisabled()
    state = make.none
    await click('Check again')
    expect(named(make.button)).toBeEnabled()
    expect(sent()).toBe(1)
  })
})

describe('approve an invite request, with no answer', () => {
  const EMAIL = 'eve@example.test'
  const WRITE = `${REQUESTS}/r1/approve`
  let waiting = true
  const issued = { code: 'THE-NEW-CODE', request: { ...request('r1', EMAIL), state: 'issued' }, email: 'not_requested' }

  async function show(write: Handler) {
    waiting = true
    const read = () => (waiting ? queue(request('r1', EMAIL)) : queue())
    const api = await open('/admin/invite-requests', {
      ...BASE,
      'GET /api/admin/settings': settings(),
      [`GET ${PENDING_PAGE}`]: read,
      [`GET ${PENDING_LOOK}`]: read,
      [`POST ${WRITE}`]: write,
    })
    await click('Approve')
    await click('Approve and create code')
    return { sent: () => api.to('POST', WRITE).length }
  }

  it('shows the code of a late answer also after the form was closed', async () => {
    const held = later()
    const { sent } = await show(held.handler)
    await late()
    expect(said()).toHaveTextContent(text('unknown.admin.approve.not.late', { email: EMAIL, check: 'Check again' }))
    expect(named('Approve and create code')).toBeDisabled()
    await click('Cancel')
    waiting = false
    await held.give(json(issued, 201))
    expect(screen.getByTestId('one-time-code')).toHaveTextContent('THE-NEW-CODE')
    quiet()
    expect(sent()).toBe(1)
  })

  it('says that the request is not waiting any more, and keeps a late code', async () => {
    const held = later()
    await show(held.handler)
    waiting = false
    await late()
    expect(said()).toHaveTextContent(text('unknown.admin.approve.there.late', { email: EMAIL }))
    await held.give(json(issued, 201))
    expect(screen.getByTestId('one-time-code')).toHaveTextContent('THE-NEW-CODE')
  })

  it('may be approved again when lost and still waiting; then an "already decided" tells of the lost code', async () => {
    let tries = 0
    const { sent } = await show((body, headers) => {
      if (tries++ === 0) return lost(body, headers)
      waiting = false
      return reason(409, 'already_decided')
    })
    expect(said()).toHaveTextContent(text('unknown.admin.approve.not.lost', { email: EMAIL }))
    await click('Approve and create code')
    expect(sent()).toBe(2)
    expect(screen.getByText(text('unknown.admin.approve.there.lost', { email: EMAIL }))).toBeInTheDocument()
    expect(screen.queryByTestId('one-time-code')).toBeNull()
  })
})

describe('grant an entitlement, with no answer', () => {
  const WRITE = `${USER_PATH}/entitlements`
  const granted = { ...ENTITLEMENT, id: 'e9', plan_id: 'instructor', note: 'press' }
  /** The very same grant, made before: not the one that is looked for. */
  const older = { ...granted, id: 'e1' }
  let rows: object[] = []

  async function show(write: Handler) {
    rows = [older]
    const api = await open(`/admin/users/${USER}`, {
      ...BASE,
      [`GET ${USER_PATH}`]: () => detail({ entitlements: rows }),
      [`POST ${WRITE}`]: write,
    })
    await fill('Note (optional, admins only)', 'press')
    await click('Grant')
    return { sent: () => api.to('POST', WRITE).length }
  }
  const note = () => screen.getByLabelText('Note (optional, admins only)')

  it('is not offered while the answer can still come, and keeps what was typed since', async () => {
    const held = later()
    const { sent } = await show(held.handler)
    await late()
    expect(named('Grant')).toBeDisabled()
    await fill('Note (optional, admins only)', 'typed since')
    rows = [older, { ...granted, note: 'other' }]
    await held.give(json(granted, 201))
    expect(note()).toHaveValue('typed since')
    expect(sent()).toBe(1)
  })

  it('takes a new entitlement like the one asked for as done; an older one is not it', async () => {
    const { sent } = await show((body, headers) => {
      rows = [older, granted]
      return lost(body, headers)
    })
    quiet()
    expect(screen.getByText(en['unknown.write.went'])).toBeInTheDocument()
    expect(note()).toHaveValue('')
    expect(sent()).toBe(1)
  })

  it('looks once more before a second grant and sends none when the first one has arrived', async () => {
    const { sent } = await show(lost)
    expect(said()).toHaveTextContent(text('unknown.admin.grant.lost'))
    expect(note()).toHaveValue('press')
    rows = [older, granted]
    await click('Grant')
    expect(sent()).toBe(1)
    expect(screen.getByText(ADMIN_TEXTS['unknown.admin.grant.there'])).toBeInTheDocument()
    quiet()
  })

  it('sends a second grant only when it has looked and there is none', async () => {
    let tries = 0
    const { sent } = await show((body, headers) => (tries++ === 0 ? lost(body, headers) : json(granted, 201)))
    await click('Grant')
    expect(sent()).toBe(2)
    quiet()
  })

  it('is not offered when it cannot look', async () => {
    let down = false
    await open(`/admin/users/${USER}`, {
      ...BASE,
      [`GET ${USER_PATH}`]: () => (down ? reason(500, 'oops') : detail()),
      [`POST ${WRITE}`]: (body: unknown, headers: Headers) => {
        down = true
        return lost(body, headers)
      },
    })
    await click('Grant')
    expect(said()).toHaveTextContent('we could not look either')
    expect(named('Grant')).toBeDisabled()
  })
})

describe('delete an account, with no answer', () => {
  let gone = false
  async function show(write: Handler) {
    gone = false
    const api = await open(`/admin/users/${USER}`, {
      ...BASE,
      [`GET ${USER_PATH}`]: () => (gone ? reason(404, 'not_found') : detail()),
      [`DELETE ${USER_PATH}`]: write,
      'GET /api/admin/users?offset=0&limit=50': { users: [], next_offset: null },
    })
    await click('Delete account')
    await fill('Email', 'rider@example.test')
    await click('Delete for good')
    return { sent: () => api.to('DELETE', USER_PATH).length }
  }

  it('keeps the typed email, says what it saw, and may be deleted again', async () => {
    let tries = 0
    const { sent } = await show((body, headers) => {
      if (tries++ === 0) return lost(body, headers)
      gone = true
      return reason(404, 'not_found')
    })
    expect(said()).toHaveTextContent(text('unknown.admin.deleteUser.lost'))
    expect(screen.getByLabelText('Email')).toHaveValue('rider@example.test')
    await click('Delete for good')
    expect(sent()).toBe(2)
    expect(window.location.pathname).toBe('/admin/users')
  })

  it('leaves the page only when the account is seen to be gone', async () => {
    await show(never)
    expect(window.location.pathname).toBe(`/admin/users/${USER}`)
    gone = true
    await late()
    expect(window.location.pathname).toBe('/admin/users')
  })

  it('says it on the page when the dialog was closed meanwhile', async () => {
    await show(never)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await late()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(said()).toHaveTextContent(text('unknown.admin.deleteUser.late', { check: 'Check again' }))
  })
})

describe('send a test mail, with no answer', () => {
  const WRITE = '/api/admin/mail/weekly_news/test'
  async function show(write: Handler) {
    const api = await open('/admin/mail', { ...BASE, 'GET /api/admin/mail': mail(), [`POST ${WRITE}`]: write })
    await click('Send test to me')
    return { sent: () => api.to('POST', WRITE).length }
  }

  it('waits for the answer and uses it late', async () => {
    const held = later()
    const { sent } = await show(held.handler)
    await late()
    expect(said()).toHaveTextContent(text('unknown.admin.testMail.late'))
    expect(named('Send test to me')).toBeDisabled()
    await held.give({ sent: true })
    quiet()
    expect(screen.getByText('Sent to your own address.')).toBeInTheDocument()
    expect(sent()).toBe(1)
  })

  it('claims nothing when lost, and may then send again', async () => {
    const { sent } = await show(lost)
    expect(said()).toHaveTextContent(text('unknown.admin.testMail.lost'))
    expect(screen.queryByText('Sent to your own address.')).toBeNull()
    await click('Send test to me')
    expect(sent()).toBe(2)
  })

  it('keeps the mail server refusal a refusal', async () => {
    await show(() => reason(502, 'send_failed'))
    quiet()
    expect(screen.getByRole('alert')).toHaveTextContent('The mail server did not accept the message.')
  })
})
