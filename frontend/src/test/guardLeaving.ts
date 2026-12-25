import { fireEvent, screen, within } from '@testing-library/react'
import { rememberCsrfToken } from '../api/client'
import { goTo } from './adminLeaving'
import { SIGNED_IN, reason, type Handler } from './fakeApi'
import { later, lost, open, settle } from './openApp'

// What a press that needs a confirmation waits for, and leaving meanwhile (#1696).

export const WAITS = [
  'the session read before it',
  'the answer that asks for a confirmation',
  'the open prompt',
  'the check of what was typed',
  'the session read after the check',
  'the session read right before it is sent again',
] as const
export type Wait = (typeof WAITS)[number]

export interface Asking {
  url: string
  /** `METHOD /path` of the request that is refused without a confirmation. */
  write: string
  /** Whether it asks for the password or for a code. */
  asks?: 'code'
  /** The action in the words of the prompt and of its button. */
  words: string
  routes?: Record<string, Handler | object>
  /** What is done before the press, and has its own requests. */
  ready?: () => Promise<void>
  act: () => Promise<void> | void
}

const SESSION = { ...SIGNED_IN, passkeys: true }
export const BASE: Record<string, Handler | object> = {
  'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
  'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
  'GET /api/auth/sessions': [],
  'GET /api/auth/passkeys': { passkeys: [], enabled: true, max: 10 },
}
const PROMPT = { password: 'Confirm it is you', code: 'Enter a two-factor code' }
const FIELD = { password: 'Current password', code: 'Authenticator or recovery code' }

export const prompt = (asks: 'password' | 'code' = 'password') => screen.queryByRole('dialog', { name: PROMPT[asks] })

/** A page that needs nothing from the server. */
export const anotherPage = () => goTo('/en/nowhere')

/** Presses and confirms up to `wait`, does `leave` there, then lets everything be answered. */
export async function pressAnd(asking: Asking, wait: Wait, leave: () => Promise<void>) {
  const at = WAITS.indexOf(wait)
  const asks = asking.asks ?? 'password'
  const session = later()
  const first = later()
  const check = later()
  let reads: Handler[] = []
  let sent = 0
  const api = await open(asking.url, {
    ...BASE,
    ...asking.routes,
    'GET /api/auth/session': (body, headers) => (reads.shift() ?? (() => SESSION))(body, headers),
    'POST /api/auth/reauth': at === 3 ? check.handler : { status: 'ok' },
    'POST /api/auth/mfa/stepup': at === 3 ? check.handler : { ok: true },
    [asking.write]: (body, headers) => {
      sent += 1
      if (sent > 1) return reason(409, 'stop')
      return at === 1 ? first.handler(body, headers) : reason(403, asks === 'code' ? 'stepup_required' : 'reauth_required')
    },
  })
  await asking.ready?.()
  if (at === 0) {
    rememberCsrfToken(null) // as after an earlier write
    reads = [session.handler]
  }
  await asking.act()
  await settle()
  const shown = prompt(asks)
  if (at > 2 && shown !== null) {
    if (at === 4) reads = [session.handler]
    if (at === 5) reads = [lost, session.handler]
    fireEvent.change(within(shown).getByLabelText(FIELD[asks]), { target: { value: '123456' } })
    fireEvent.click(within(shown).getByRole('button', { name: asking.words }))
    await settle()
  }
  const before = sent
  await leave()
  await session.give(SESSION)
  await first.give(reason(403, asks === 'code' ? 'stepup_required' : 'reauth_required'))
  await check.give({ status: 'ok' })
  await settle()
  return { api, shown, before, sent: () => sent }
}
