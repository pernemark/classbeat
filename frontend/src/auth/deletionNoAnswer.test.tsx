import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { sessionWrite } from '../api/sessionWrites'
import { keepWords, recallWords } from '../lib/waitingWords'
import { SIGNED_IN, reason, type Handler } from '../test/fakeApi'
import { firstThen, later, lost, open, pass, press, settle } from '../test/openApp'

// #1651, AC2: deleting the account with no answer. It never says "deleted" without the answer, never asks
// for a second one while the first may still be at work, and says what being signed out may mean.

const DELETE = 'POST /api/account/delete'
const ANON = { authenticated: false, csrf_token: 'a' }
let session: Handler | object

async function show(handler: Handler | object, more: Record<string, Handler | object> = {}) {
  const api = await open('/en/account#data', {
    'GET /api/auth/session': (body: unknown, headers: Headers) => (typeof session === 'function' ? (session as Handler)(body, headers) : session),
    'GET /api/auth/oauth/providers': { providers: [] },
    'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
    'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
    'GET /api/auth/sessions': [],
    [DELETE]: handler,
    ...more,
  })
  return () => api.to('POST', '/api/account/delete').length
}
const opener = () => screen.getByRole('button', { name: 'Delete my account' })
async function remove() {
  fireEvent.click(opener())
  await settle()
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'ann@example.test' } })
  fireEvent.click(dialog.getByRole('button', { name: /^Delete/ }))
  await settle()
}
const box = () => screen.getByTestId('unknown-outcome')
const DELETED = 'Your account is deleted.'

beforeEach(() => {
  vi.useFakeTimers()
  session = SIGNED_IN
})
afterEach(async () => {
  cleanup()
  await sessionWrite('in', () => Promise.resolve()) // drops what a test left open
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("the front page's words (#1663)", () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it('go when a deletion without an answer has left the browser signed out, and stay while the account is there', async () => {
    keepWords('two climbs')
    const answer = later()
    await show(answer.handler)
    await remove()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(recallWords()).toBe('two climbs')
    session = ANON
    await press('Check again')
    expect(box()).toHaveTextContent('That happens when an account is deleted')
    expect(recallWords()).toBeNull()
  })

  it('go when the browser is found signed out by another read, with the deletion still in doubt', async () => {
    keepWords('two climbs')
    await show(later().handler, { 'POST /api/auth/logout-all': () => reason(401, 'not_authenticated') })
    await remove()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(recallWords()).toBe('two climbs')
    session = ANON
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Sign-in and security' }), { button: 0 })
    await settle()
    await press('Sign out everywhere')
    expect(recallWords()).toBeNull()
  })

  it('go when a second try finds nobody signed in', async () => {
    keepWords('two climbs')
    await show(firstThen(lost, () => {
      session = ANON
      return reason(401, 'not_authenticated')
    }))
    await remove()
    expect(recallWords()).toBe('two climbs')
    await remove()
    expect(recallWords()).toBeNull()
  })
})

describe('while the answer can still come', () => {
  it('says that the account is still there so far, and asks for no second one', async () => {
    const answer = later()
    const sent = await show(answer.handler)
    await remove()
    await pass(ANSWER_TIMEOUT_MS - 1000)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await pass(1000)
    await settle()
    expect(box()).toHaveTextContent('Your account is still there so far, but it may still be deleted.')
    expect(opener()).toBeDisabled()
    await press('Check again')
    expect(opener()).toBeDisabled()
    session = ANON
    await answer.give({})
    expect(sent()).toBe(1)
    expect(window.location.pathname).toBe('/en')
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.queryByRole('button', { name: 'ann@example.test' })).toBeNull()
  })

  it('says what being signed out may mean, and "deleted" only with the answer', async () => {
    const answer = later()
    await show(answer.handler)
    await remove()
    session = ANON
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(box()).toHaveTextContent('That happens when an account is deleted, but we cannot be certain.')
    expect(document.body).not.toHaveTextContent(DELETED)
    await answer.give({})
    expect(box()).toHaveTextContent(DELETED)
  })

  it('a refusal that comes late is told where the doubt was told', async () => {
    const answer = later()
    await show(answer.handler)
    await remove()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    await answer.give(reason(400, 'confirmation_mismatch'))
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(opener()).toBeEnabled()
  })
})

describe('when no answer can come any more', () => {
  it('may be asked for again once the account is seen to be there', async () => {
    const sent = await show(firstThen(lost, () => {
      session = ANON
      return {}
    }))
    await remove()
    expect(box()).toHaveTextContent('your account was still there')
    expect(box()).toHaveTextContent('or delete the account again')
    await remove()
    expect(sent()).toBe(2)
    expect(window.location.pathname).toBe('/en')
  })

  it('a second one that finds nobody signed in says that the first may have worked', async () => {
    await show(firstThen(lost, () => {
      session = ANON
      return reason(401, 'not_authenticated')
    }))
    await remove()
    await remove()
    expect(box()).toHaveTextContent('you are signed out now')
    expect(document.body).not.toHaveTextContent(DELETED)
  })

  it('one that finds nobody signed in at once speaks of no deletion', async () => {
    const sent = await show(() => {
      session = ANON
      return reason(401, 'not_authenticated')
    })
    await remove()
    expect(sent()).toBe(1)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(document.body).not.toHaveTextContent(/when an account is deleted/)
  })

  it('knows nothing when the session cannot be read either, and looks again', async () => {
    await show((body, headers) => {
      session = () => reason(500, 'boom')
      return lost(body, headers)
    })
    await remove()
    expect(box()).toHaveTextContent('we cannot tell whether your account is deleted')
    session = ANON
    await press('Check again')
    expect(box()).toHaveTextContent('you are signed out now')
  })

  it('says nothing about it to whoever signs in next', async () => {
    await show((body, headers) => {
      session = ANON
      return lost(body, headers)
    }, {
      'POST /api/auth/login': () => {
        session = { ...SIGNED_IN, user: { id: 'u2', email: 'bo@example.test', role: 'user' }, session: { ...SIGNED_IN.session, id: 's2' } }
        return { id: 'u2', role: 'user' }
      },
    })
    await remove()
    expect(box()).toHaveTextContent('you are signed out now')
    fireEvent.click(screen.getAllByRole('link', { name: 'Sign in' }).at(-1) as HTMLElement)
    await settle()
    expect(box()).toHaveTextContent('you are signed out now')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bo@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a password' } })
    await press('Sign in')
    expect(screen.getByRole('button', { name: 'bo@example.test' })).toBeInTheDocument()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })
})

it.each([['late', false], ['lost', true]])('an open notice (%s) is not shown to another user who signs in', async (_, isLost) => {
  await show(isLost ? lost : later().handler, {
    'POST /api/auth/logout': () => {
      session = ANON
      return {}
    },
    'POST /api/auth/login': () => {
      session = { ...SIGNED_IN, user: { id: 'u2', email: 'bo@example.test', role: 'user' }, session: { ...SIGNED_IN.session, id: 's2' } }
      return { id: 'u2', role: 'user' }
    },
  })
  await remove()
  if (!isLost) await pass(ANSWER_TIMEOUT_MS)
  await settle()
  expect(box()).toHaveTextContent('account')
  fireEvent.click(screen.getAllByRole('button', { name: 'Sign out' }).at(-1) as HTMLElement)
  await settle()
  fireEvent.click(screen.getAllByRole('link', { name: 'Sign in' })[0] as HTMLElement)
  await settle()
  expect(box()).toHaveTextContent('still there')
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bo@example.test' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a password' } })
  await press('Sign in')
  expect(screen.getByRole('button', { name: 'bo@example.test' })).toBeInTheDocument()
  expect(screen.queryByTestId('unknown-outcome')).toBeNull()
})
