import { act, fireEvent, screen, within } from '@testing-library/react'
import { expect } from 'vitest'
import { rememberCsrfToken } from '../api/client'
import { ADMIN, BASE } from './adminNoAnswerData'
import { reason, type Handler } from './fakeApi'
import { later, open, settle } from './openApp'

// What an admin press waits for before its request goes out, and leaving the page meanwhile (#1652).

const STEPUP = 'POST /api/auth/mfa/stepup'
const asksCode: Handler = () => reason(403, 'stepup_required')

/** Another address, as with Back: it works behind a dialog too. */
export async function goTo(path: string) {
  await act(async () => {
    window.history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await Promise.resolve()
  })
  await settle()
}
/** A page of the admin area that reads nothing. */
export const leave = () => goTo('/admin/nowhere')

export async function enterCode() {
  const dialog = within(screen.getByRole('dialog', { name: 'Enter a two-factor code' }))
  fireEvent.change(dialog.getByLabelText('Authenticator or recovery code'), { target: { value: '123456' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Continue' }))
  await settle()
}

/** The session read before a write, held once `hold` was called: the token is dropped after every write. */
export function heldSession(session: object = ADMIN) {
  const held = later()
  let holding = false
  const route: Handler = (body, headers) => (holding ? held.handler(body, headers) : session)
  const hold = () => {
    rememberCsrfToken(null)
    holding = true
  }
  /** The next ones are answered again; what is held stays held. */
  const release = () => { holding = false }
  const give = () => {
    release()
    return held.give(session)
  }
  return { route, hold, release, give }
}

export const WAITS = [
  'the session read before it',
  'an answer that asks for a code',
  'the question for the code',
  'the check of the code',
] as const
export type Wait = (typeof WAITS)[number]

export interface Press {
  url: string
  /** `METHOD /path`. */
  write: string
  routes: Record<string, Handler | object>
  act: () => Promise<void>
}

/**
 * Presses, and leaves the page (or does `instead`) while the request waits for `wait`. Returns how often it was
 * sent before and in all, once everything has been answered.
 */
export async function pressAndLeave(wait: Wait, press: Press, instead: () => Promise<void> = leave) {
  const session = heldSession()
  const first = later()
  const check = later()
  const early = wait === WAITS[0] || wait === WAITS[1]
  let calls = 0
  const write: Handler = (body, headers) => {
    calls += 1
    if (wait === WAITS[1] && calls === 1) return first.handler(body, headers)
    return !early && calls === 1 ? asksCode(body, headers) : reason(409, 'stop')
  }
  await open(press.url, {
    ...BASE,
    ...press.routes,
    'GET /api/auth/session': session.route,
    [STEPUP]: wait === WAITS[3] ? check.handler : { ok: true },
    [press.write]: write,
  })
  if (wait === WAITS[0]) session.hold()
  await press.act()
  if (wait === WAITS[3]) await enterCode()
  const before = calls
  await instead()
  const asking = screen.queryByRole('dialog') !== null
  if (wait === WAITS[0]) await session.give()
  if (wait === WAITS[1]) await first.give(reason(403, 'stepup_required'))
  if (wait === WAITS[3]) await check.give({ ok: true })
  return { before, asking, sent: () => calls }
}

/** Left meanwhile: not sent any more, and no code is asked for it. */
export async function leaveDuring(wait: Wait, press: Press, instead?: () => Promise<void>) {
  const { before, asking, sent } = await pressAndLeave(wait, press, instead)
  expect(before).toBe(wait === WAITS[0] ? 0 : 1)
  expect(asking).toBe(false) // at once, also while a code is being checked
  expect(sent()).toBe(before)
  expect(screen.queryByRole('dialog')).toBeNull()
}
