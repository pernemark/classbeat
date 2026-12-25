import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, json, SIGNED_IN, type Handler } from '../test/fakeApi'
import { COOKIE_WRITES } from '../test/writeSites'
import { deleteAccount, exportMyData } from './accountData'
import { login } from './auth'
import { startMowlQr } from './connections'
import { ANSWER_TIMEOUT_MS, NoAnswerError, OutcomeUnknownError, PROVIDER_READ_TIMEOUT_MS, SupersededError, type Listener } from './deadline'
import { confirmTotp, reauthWithPassword, reauthWithTotp, regenerateRecoveryCodes, stepUp, verifyMfa } from './mfa'
import { reauthFinish, registerStart } from './passkeys'
import { startPlayerLink } from './player'
import { sessionWrite } from './sessionWrites'
import { startSpotify } from './spotify'

// #1651: a late answer that would replace the session cookie is dropped when someone signs in meanwhile,
// and a start that only leaves something unused behind is given up.

const never: Handler = () => new Promise(() => undefined)
const settled = (promise: Promise<unknown>) => promise.then(() => 'answered', (error: unknown) => error)
/** Lets the CSRF read and the send go out. */
const out = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(async () => {
  await sessionWrite('in', () => Promise.resolve())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const CALLS: Record<(typeof COOKIE_WRITES.rotate)[number] | 'deleteAccount', [string, (listener: Listener) => Promise<unknown>]> = {
  confirmTotp: ['/api/auth/mfa/totp/confirm', (listener) => confirmTotp('sealed', '123456', listener)],
  verifyMfa: ['/api/auth/mfa/verify', (listener) => verifyMfa('123456', listener)],
  stepUp: ['/api/auth/mfa/stepup', (listener) => stepUp('123456', listener)],
  reauthWithPassword: ['/api/auth/reauth', (listener) => reauthWithPassword('a password', listener)],
  reauthWithTotp: ['/api/auth/reauth/totp', (listener) => reauthWithTotp('123456', listener)],
  reauthFinish: ['/api/auth/passkeys/reauth/finish', (listener) => reauthFinish({}, listener)],
  deleteAccount: ['/api/account/delete', (listener) => deleteAccount('ann@example.test', listener)],
}

describe.each(Object.entries(CALLS))('%s', (_, [path, call]) => {
  it('is dropped by a sign-in that is sent while it is open, and drops none itself', async () => {
    let signal: AbortSignal | null | undefined
    const api = fakeApi({
      'GET /api/auth/session': SIGNED_IN,
      [`POST ${path}`]: never,
      'POST /api/auth/login': { id: 'u2', role: 'user' },
    })
    const fake = fetch
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
      if (input !== path) return fake(input, init)
      signal = init?.signal
      // As a browser does: an aborted request rejects.
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')) })
        void fake(input, init)
      })
    })
    const open = settled(call(() => undefined))
    await out()
    expect(api.to('POST', path)).toHaveLength(1)
    expect(signal?.aborted).toBe(false)
    const next = settled(login('bo@example.test', 'a password', null, () => undefined))
    await out()
    expect(signal?.aborted).toBe(true)
    expect(await open).toBeInstanceOf(SupersededError)
    expect(await next).toBe('answered')
  })
})

it.each([
  ['a passkey', '/api/auth/passkeys/register/start', registerStart, ANSWER_TIMEOUT_MS],
  ['Spotify', '/api/connections/spotify/start', () => startSpotify('0'.repeat(32), false, false), ANSWER_TIMEOUT_MS],
  ['the player', '/api/connections/player/start', startPlayerLink, ANSWER_TIMEOUT_MS],
  ['a MOWL code', '/api/connections/mowl/qr', startMowlQr, PROVIDER_READ_TIMEOUT_MS],
  ['the export', '/api/account/export', exportMyData, PROVIDER_READ_TIMEOUT_MS],
] as [string, string, () => Promise<unknown>, number][])('the start of %s is given up at its deadline', async (_, path, call, deadline) => {
  const api = fakeApi({ 'GET /api/auth/session': SIGNED_IN, [`POST ${path}`]: never })
  let result: unknown
  void settled(call()).then((how) => {
    result = how
  })
  await out()
  expect(api.to('POST', path)).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(deadline - 1)
  expect(result).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1)
  expect(result).toBeInstanceOf(NoAnswerError)
})

it('recovery codes that did not arrive whole are a lost answer: the old ones may be dead', async () => {
  fakeApi({ 'GET /api/auth/session': SIGNED_IN, 'POST /api/auth/mfa/recovery-codes': () => json({ recovery_codes: 'aaaa' }) })
  expect(await settled(regenerateRecoveryCodes(() => undefined))).toBeInstanceOf(OutcomeUnknownError)
})
