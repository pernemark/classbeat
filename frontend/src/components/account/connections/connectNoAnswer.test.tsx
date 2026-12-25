import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../../api/deadline'
import type { Connection, ConnectionsAnswer } from '../../../api/connections'
import { en } from '../../../i18n/en'
import { SIGNED_IN, reason, type Handler } from '../../../test/fakeApi'
import { later, lost, open, pass, settle } from '../../../test/openApp'
import { madeSince } from './connectWrite'

// #1651: connecting with a password when the answer is late or lost, beyond what every card does
// (accountNoAnswer.test.tsx): the password is gone, a reconnect is told from the old connection, a
// disconnect that may still arrive keeps Connect shut, and Swedebeat's preference stays in step.

const PREF = '/api/connections/swedebeat/preference'
const row = (provider: string, more: object = {}) => ({
  id: `c-${provider}`, provider, status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z',
  last_used_at: null, expires_at: null, account: null, ...more,
})
const list = (...connections: object[]) => ({ connections, swedebeat: { enabled: true, available: true, uses_swedebeat: false } })

let state: object
async function show(before: object, routes: Record<string, Handler | object>) {
  state = before
  return open('/en/account', {
    'GET /api/auth/session': SIGNED_IN,
    'GET /api/auth/oauth/providers': { providers: [] },
    'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
    'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
    'GET /api/connections': () => state,
    [`PUT ${PREF}`]: (body: unknown) => body,
    ...routes,
  })
}
const named = (name: string) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement
const click = async (name: string) => {
  fireEvent.click(named(name))
  await settle()
}
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
async function connect(which: 'mowl' | 'swed', button = which === 'mowl' ? en['mowl.connectButton'] : en['swed.connect']) {
  if (screen.queryByRole('dialog') === null) await click(button)
  type(which === 'mowl' ? en['mowl.emailLabel'] : en['swed.email'], 'rider@example.test')
  type(which === 'mowl' ? en['mowl.passwordLabel'] : en['swed.password'], 'a secret')
  if (which === 'swed') {
    const box = screen.getByRole<HTMLInputElement>('checkbox')
    if (!box.checked) fireEvent.click(box)
  }
  await click(button)
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each([
  ['mowl', '/api/connections/mowl', en['mowl.passwordLabel']],
  ['swed', '/api/connections/swedebeat', en['swed.password']],
] as const)('%s: the password leaves the page when the wait ends, and the late connection is still used after closing', async (which, path, label) => {
  const answer = later()
  const api = await show(list(), { [`POST ${path}`]: answer.handler })
  await connect(which)
  await pass(ANSWER_TIMEOUT_MS)
  await settle()
  expect(screen.getByLabelText<HTMLInputElement>(label).value).toBe('')
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  await settle()
  expect(screen.queryByRole('dialog')).toBeNull()
  const made = row(which === 'mowl' ? 'mowl' : 'swedebeat')
  state = list(made)
  await answer.give(made)
  expect(screen.getByText(en[which === 'mowl' ? 'mowl.connected' : 'swed.connected'])).toBeInTheDocument()
  expect(api.to('POST', path)).toHaveLength(1)
})

it('a refusal of the service itself is an answer: nothing was stored', async () => {
  await show(list(), { 'POST /api/connections/mowl': () => reason(502, 'upstream_unavailable') })
  await connect('mowl')
  expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent(en['mowl.err.upstream_unavailable'])
})

it('says that another try signs the phone out again, only once it may be tried', async () => {
  const answer = later()
  await show(list(), { 'POST /api/connections/swedebeat': answer.handler })
  await connect('swed')
  await pass(ANSWER_TIMEOUT_MS)
  await settle()
  expect(screen.getByTestId('unknown-outcome')).not.toHaveTextContent(en['unknown.connect.phone'])
  await answer.give(reason(500, 'boom'))
  expect(screen.getByTestId('unknown-outcome')).toHaveTextContent(en['unknown.connect.phone'])
})

it('Connect stays shut while a disconnect may still arrive', async () => {
  const answer = later()
  await show(list(row('mowl')), { 'DELETE /api/connections/mowl': answer.handler })
  await click(en['mowl.disconnect'])
  await click(en['mowl.yesDisconnect'])
  state = list(row('mowl', { status: 'needs_reconnect' }))
  await pass(ANSWER_TIMEOUT_MS)
  await settle()
  expect(within(screen.getByTestId('connection-mowl')).getByRole('button')).toBeDisabled()
  state = list()
  await answer.give({})
  expect(within(screen.getByTestId('connection-mowl')).getByRole('button')).toBeEnabled()
})

describe("Swedebeat's preference", () => {
  const stored = (api: Awaited<ReturnType<typeof show>>) => api.to('PUT', PREF).map((call) => (call.body as { uses_swedebeat: boolean }).uses_swedebeat)

  it('is put back after a lost connect only when the dialog is closed without a connection', async () => {
    const api = await show(list(), { 'POST /api/connections/swedebeat': lost })
    await connect('swed')
    expect(stored(api)).toEqual([true])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await settle()
    expect(stored(api)).toEqual([true, false])
  })

  it('is not put back while the connect is still open, and not at all when it made the connection', async () => {
    const answer = later()
    const api = await show(list(), { 'POST /api/connections/swedebeat': answer.handler })
    await connect('swed')
    await pass(ANSWER_TIMEOUT_MS)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await settle()
    expect(stored(api)).toEqual([true])
    state = list(row('swedebeat'))
    await answer.give(row('swedebeat'))
    expect(stored(api)).toEqual([true])
  })
})

it('tells a new connection from the one there was', () => {
  const one = (more: Partial<Connection> = {}): Connection => ({
    id: 'c', provider: 'mowl', status: 'connected', lastError: null, connectedAt: 'then', lastUsedAt: null, account: null, ...more,
  })
  const seen = (...connections: Connection[]) => ({ connections }) as ConnectionsAnswer
  expect(madeSince(null, 'mowl', seen())).toBeNull()
  expect(madeSince(null, 'mowl', seen(one()))).toEqual(one())
  expect(madeSince(null, 'swedebeat', seen(one()))).toBeNull()
  expect(madeSince(one(), 'mowl', seen(one()))).toBeNull()
  expect(madeSince(one(), 'mowl', seen(one({ connectedAt: 'now' })))).not.toBeNull()
  expect(madeSince(one({ status: 'needs_reconnect' }), 'mowl', seen(one({ status: 'needs_reconnect' })))).toBeNull()
  expect(madeSince(one({ status: 'needs_reconnect' }), 'mowl', seen(one()))).not.toBeNull()
})
