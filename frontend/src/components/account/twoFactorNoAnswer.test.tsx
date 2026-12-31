import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/client'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { sessionWrite } from '../../api/sessionWrites'
import { GuardProvider } from '../../auth/GuardProvider'
import { SessionProvider } from '../../auth/SessionContext'
import { reloadPage } from '../../lib/reloadPage'
import { AdminLayout } from '../../pages/admin/AdminLayout'
import { StepUpProvider, useAdminWrite } from '../../pages/admin/StepUp'
import { RouterProvider } from '../../router/Router'
import { SIGNED_IN, fakeApi, reason, type Handler } from '../../test/fakeApi'
import { MfaPrompt, TwoFactor } from './TwoFactor'

// #1608: setting up two-factor could stop without a code. A read or a start with no answer is given up
// and can be tried again. A change is not: the server may have acted. What it says afterwards is
// copied from backend/tests/test_auth_mfa_lost_answers.py, which gets it from the real routes.

vi.mock('../../lib/reloadPage', () => ({ reloadPage: vi.fn() }))

const NEVER: Handler = () => new Promise<never>(() => undefined)
const NO_ANSWER = 'We stopped waiting for the server. It is safe to try again.'
const STARTED = { secret: 'JBSWY3DPEHPK3PXP', otpauth_uri: 'otpauth://totp/x', qr_svg: '<svg/>', pending: 'sealed' }
const OFF = { totp_enabled: false, recovery_codes_left: 0 }
const ON = { totp_enabled: true, recovery_codes_left: 10 }
const CODES = { recovery_codes: ['aaaa-1111', 'bbbb-2222'] }
const RELOAD = 'Reload the page'
const LOST: Handler = () => Promise.reject(new TypeError('Failed to fetch'))
const SET_UP = 'Set up authenticator'

/** Answers in turn; the last one repeats. */
function inTurn(...answers: (Handler | object)[]): Handler {
  let n = 0
  return (body, headers) => {
    const answer = answers[Math.min(n++, answers.length - 1)]
    return typeof answer === 'function' ? (answer as Handler)(body, headers) : answer
  }
}

async function pass(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms))
}
async function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
  await pass(0)
}
/** New recovery codes asks first (#1688). */
async function newCodes() {
  await press('New recovery codes')
  await press('Make new recovery codes')
}
/** An answer the test gives when it wants to. */
function later() {
  let give!: (answer: unknown) => void
  const answer = new Promise<unknown>((resolve) => {
    give = resolve
  })
  return { handler: (() => answer) as Handler, give: async (value: unknown) => { give(value); await pass(0) } }
}
function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
/** The message, and the way out that is there with it. */
async function expectUnknown(text: RegExp) {
  expect(screen.getByText(text)).toHaveTextContent(/^We cannot tell whether that worked\./)
  expect(screen.queryByText(/try again/i)).toBeNull()
  vi.mocked(reloadPage).mockClear()
  await press(RELOAD)
  expect(reloadPage).toHaveBeenCalledTimes(1)
}
function expectKnown() {
  expect(screen.queryByText(/We cannot tell/)).toBeNull()
  expect(screen.queryByRole('button', { name: RELOAD })).toBeNull()
}
async function show(ui: React.ReactNode, routes: Record<string, Handler | object>) {
  const api = fakeApi({ 'GET /api/auth/session': SIGNED_IN, 'GET /api/auth/mfa': OFF, ...routes })
  render(
    <SessionProvider>
      <RouterProvider>
        <GuardProvider>{ui}</GuardProvider>
      </RouterProvider>
    </SessionProvider>,
  )
  await pass(0)
  return api
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('two-factor set-up when a request gets no answer', () => {
  it('says so, and the second press shows the key', async () => {
    const api = await show(<TwoFactor />, { 'POST /api/auth/mfa/totp/start': inTurn(NEVER, STARTED) })
    await press(SET_UP)
    expect(screen.getByRole('button', { name: SET_UP })).toBeDisabled()
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: SET_UP })).toBeEnabled()
    await press(SET_UP)
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
    expect(screen.queryByText(NO_ANSWER)).toBeNull()
    expect(api.to('POST', '/api/auth/mfa/totp/start')).toHaveLength(2)
  })

  it('goes on after "confirm it is you" when the session read behind it gets no answer', async () => {
    await show(<TwoFactor />, {
      // The first read is the page's own, the second the token of the repeated start.
      'GET /api/auth/session': inTurn(SIGNED_IN, NEVER, SIGNED_IN),
      'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
      'POST /api/auth/reauth': {},
      'POST /api/auth/mfa/totp/start': inTurn(() => reason(403, 'reauth_required'), STARTED),
    })
    await press(SET_UP)
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'a password' } })
    await submit('Confirm with password')
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
  })

  it('the account page’s section says so and loads on Try again', async () => {
    await show(<TwoFactor />, { 'GET /api/auth/mfa': inTurn(NEVER, OFF) })
    expect(screen.getByText('Loading')).toBeInTheDocument()
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    await press('Try again')
    expect(screen.getByRole('button', { name: SET_UP })).toBeEnabled()
  })

  it.each(['GET /api/admin/whoami', 'GET /api/auth/mfa'])('the admin area gives up on %s and loads on Try again', async (route) => {
    const answers = { 'GET /api/admin/whoami': () => reason(403, 'mfa_required'), 'GET /api/auth/mfa': OFF }
    await show(<AdminLayout>area</AdminLayout>, {
      ...answers,
      [route]: inTurn(NEVER, answers[route as keyof typeof answers]),
    })
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText('Something went wrong. Try again in a moment.')).toBeInTheDocument()
    await press('Try again')
    expect(screen.getByRole('button', { name: SET_UP })).toBeEnabled()
  })
})

const TURN_ON = 'Turn on two-factor'
const CONFIRM = '/api/auth/mfa/totp/confirm'
const MAYBE_ON = /may already be on, so keep the entry in your authenticator app and reload the page/
const MAYBE_OFF = /may already be off\. Reload the page/
const OLD_CODES = /old recovery codes may no longer work\. Reload the page and make new ones/
const CHECK = /Reload the page, and sign in again if you are asked to/
const busy = () => reason(503, 'busy')
const anonymous = () => reason(401, 'not_authenticated')

async function turnOn(confirm: Handler | object, routes: Record<string, Handler | object> = {}) {
  const api = await show(<TwoFactor />, {
    'POST /api/auth/mfa/totp/start': STARTED,
    [`POST ${CONFIRM}`]: confirm,
    ...routes,
  })
  await press(SET_UP)
  type('Code from the app', '123456')
  await press(TURN_ON)
  return api
}
/** Presses the button of one of the forms of "Confirm it is you". */
async function submit(form: string) {
  fireEvent.click(within(screen.getByRole('form', { name: form })).getByRole('button'))
  await pass(0)
}
/** What the Enter key does, whatever the button says. */
async function enter(label: string) {
  const form = screen.getByLabelText(label).closest('form')
  if (form === null) throw new Error('no form')
  fireEvent.submit(form)
  await pass(0)
}

describe('turning two-factor on when the answer is late or lost', () => {
  it('says it may be on, sends nothing more, and shows the codes of a late answer', async () => {
    const answer = later()
    const api = await turnOn(answer.handler)
    await pass(ANSWER_TIMEOUT_MS - 1)
    expectKnown()
    await pass(1)
    await expectUnknown(MAYBE_ON)
    for (const next of [/sign in again and use a code from the app/, /make new recovery codes/, /set it up again\. Delete the old entry in the app only once the new one works/]) {
      expect(screen.getByText(next)).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: TURN_ON })).toBeDisabled()
    await enter('Code from the app')
    await pass(600_000)
    expect(api.to('POST', CONFIRM)).toHaveLength(1)
    await answer.give(CODES)
    expectKnown()
    expect(screen.getByText('aaaa-1111')).toBeInTheDocument()
  })

  it.each([
    ['a lost connection', LOST],
    ['a replaced session, after the browser sent it twice', anonymous],
    ['a "busy", which may be from after the commit', busy],
    ['codes that did not arrive whole', { recovery_codes: 'aaaa' }],
  ])('says it may be on after %s, and sends nothing more', async (_name, answer) => {
    const api = await turnOn(answer)
    await expectUnknown(MAYBE_ON)
    await enter('Code from the app')
    expect(api.to('POST', CONFIRM)).toHaveLength(1)
  })

  it('a page that still holds the replaced session: refused token, anonymous session', async () => {
    const api = await turnOn(inTurn(() => reason(403, 'csrf_token_invalid'), anonymous), {
      'GET /api/auth/session': inTurn(SIGNED_IN, SIGNED_IN, { authenticated: false, csrf_token: 'csrf-anon' }),
    })
    await expectUnknown(MAYBE_ON)
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
    expect(api.to('POST', CONFIRM)).toHaveLength(1) // nobody is signed in: not sent again
  })

  it('keeps the codes until they are saved, whatever the session read would say', async () => {
    const api = await turnOn(CODES, { 'GET /api/auth/session': inTurn(SIGNED_IN, SIGNED_IN, LOST) })
    await pass(600_000)
    // The page's own, and the token for the confirm. None after it.
    expect(api.to('GET', '/api/auth/session')).toHaveLength(2)
    expect(screen.getByText('aaaa-1111')).toBeInTheDocument()
    await press('I saved them')
    expect(api.to('GET', '/api/auth/session')).toHaveLength(3)
  })

  it('a wrong code is an ordinary answer: the next one can be sent', async () => {
    await turnOn(inTurn(() => reason(400, 'invalid_code'), CODES))
    expectKnown()
    await press(TURN_ON)
    expect(screen.getByText('aaaa-1111')).toBeInTheDocument()
  })

  it('starts again when another device turned it on meanwhile', async () => {
    await turnOn(() => reason(409, 'totp_changed'), {
      'POST /api/auth/mfa/totp/start': inTurn(STARTED, { ...STARTED, secret: 'SECONDKEY' }),
    })
    expect(screen.getByText('Your two-factor setup changed meanwhile. Start again.')).toBeInTheDocument()
    await press(SET_UP)
    expect(screen.getByText('SECONDKEY')).toBeInTheDocument()
    expect(screen.getByLabelText('Code from the app')).toHaveValue('')
  })
})

describe('turning two-factor off when the answer is late or lost', () => {
  const REMOVE = '/api/auth/mfa/totp'
  async function turnOff(remove: Handler | object, routes: Record<string, Handler | object> = {}) {
    const api = await show(<TwoFactor />, { 'GET /api/auth/mfa': ON, [`DELETE ${REMOVE}`]: remove, ...routes })
    await press('Remove two-factor')
    await press('Remove two-factor') // the second one confirms
    return api
  }

  it('says it may be off while listening, and a late answer shows it off', async () => {
    const answer = later()
    const api = await turnOff(answer.handler)
    await pass(ANSWER_TIMEOUT_MS)
    await expectUnknown(MAYBE_OFF)
    expect(screen.getByRole('button', { name: 'Remove two-factor' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'New recovery codes' })).toBeDisabled()
    await answer.give({})
    expectKnown()
    expect(screen.getByRole('button', { name: SET_UP })).toBeEnabled()
    expect(api.to('DELETE', REMOVE)).toHaveLength(1)
  })

  it('says it may be off after a lost connection', async () => {
    await turnOff(LOST)
    await expectUnknown(MAYBE_OFF)
  })

  it('shows it off when it already was: the step-up no code can pass is not a dead end', async () => {
    await turnOff(() => reason(403, 'stepup_required'), {
      'POST /api/auth/mfa/stepup': () => reason(409, 'totp_not_enabled'),
    })
    type('Authenticator or recovery code', '123456')
    await enter('Authenticator or recovery code')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: SET_UP })).toBeEnabled()
  })
})

describe('new recovery codes when the answer is late or lost', () => {
  const NEW = 'New recovery codes'
  const PATH = 'POST /api/auth/mfa/recovery-codes'

  it('says the old ones may be dead while listening, and shows the codes of a late answer', async () => {
    const answer = later()
    await show(<TwoFactor />, { 'GET /api/auth/mfa': ON, [PATH]: answer.handler })
    await newCodes()
    await pass(ANSWER_TIMEOUT_MS)
    await expectUnknown(OLD_CODES)
    await answer.give(CODES)
    expectKnown()
    expect(screen.getByText('aaaa-1111')).toBeInTheDocument()
  })

  it('says so after a lost connection', async () => {
    await show(<TwoFactor />, { 'GET /api/auth/mfa': ON, [PATH]: LOST })
    await newCodes()
    await expectUnknown(OLD_CODES)
  })

  it('shows them alone: no later read can fail over them, and no button makes others', async () => {
    const api = await show(<TwoFactor />, { 'GET /api/auth/mfa': inTurn(ON, LOST), [PATH]: CODES })
    await newCodes()
    expect(screen.getByText('aaaa-1111')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: NEW })).toBeNull()
    expect(screen.queryByText(/try again/i)).toBeNull()
    expect(api.to('GET', '/api/auth/mfa')).toHaveLength(1)
  })
})

describe('the code checks when the answer is late or lost', () => {
  const LABEL = 'Authenticator or recovery code'

  const WAITING = { late: 'No answer yet.', lost: 'No answer.' }

  it('after sign-in: says so while listening, goes on with a late answer and without the session read', async () => {
    const onVerified = vi.fn()
    const answer = later()
    const onLost = vi.fn()
    const api = await show(<MfaPrompt onVerified={onVerified} onLost={onLost} waiting={WAITING} />, {
      'GET /api/auth/session': inTurn(SIGNED_IN, NEVER),
      'POST /api/auth/mfa/verify': answer.handler,
    })
    type(LABEL, '123456')
    await press('Verify')
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(WAITING.late)).toBeInTheDocument()
    await enter(LABEL)
    expect(api.to('POST', '/api/auth/mfa/verify')).toHaveLength(1)
    await answer.give({})
    expect(screen.queryByText(WAITING.late)).toBeNull()
    await pass(ANSWER_TIMEOUT_MS)
    expect(onVerified).toHaveBeenCalledTimes(1)
    expect(onLost).not.toHaveBeenCalled()
  })

  it.each([
    ['a lost connection', LOST],
    ['the 401 of a replaced session', anonymous],
    ['a "busy", which may be from after the code was spent', busy],
  ])('after sign-in: has the caller look after %s, and sends no code twice', async (_name, answer) => {
    const onVerified = vi.fn()
    const onLost = vi.fn()
    const api = await show(<MfaPrompt onVerified={onVerified} onLost={onLost} waiting={WAITING} />, { 'POST /api/auth/mfa/verify': answer })
    type(LABEL, '123456')
    await press('Verify')
    expect(screen.getByText(WAITING.lost)).toBeInTheDocument()
    expect(onLost).toHaveBeenCalledTimes(1)
    await enter(LABEL)
    expect(api.to('POST', '/api/auth/mfa/verify')).toHaveLength(1)
    expect(onVerified).not.toHaveBeenCalled()
  })

  it('step-up: cannot be closed while the answer may come in time, and a late one lets the action run', async () => {
    const answer = later()
    await show(<TwoFactor />, {
      'GET /api/auth/mfa': ON,
      'POST /api/auth/mfa/recovery-codes': inTurn(() => reason(403, 'stepup_required'), CODES),
      'POST /api/auth/mfa/stepup': answer.handler,
    })
    await newCodes()
    type(LABEL, '123456')
    await press('Make new recovery codes')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await pass(ANSWER_TIMEOUT_MS)
    await expectUnknown(CHECK)
    await answer.give({})
    expect(screen.getByText('aaaa-1111')).toBeInTheDocument()
  })

  it.each([
    ['Current password', 'Confirm with password', 'POST /api/auth/reauth'],
    [LABEL, 'Confirm with code', 'POST /api/auth/reauth/totp'],
  ])('"confirm it is you" by %s: says so while listening, and a late answer lets the action run', async (label, form, route) => {
    const answer = later()
    await show(<TwoFactor />, {
      'GET /api/auth/session': { ...SIGNED_IN, user: { ...SIGNED_IN.user, role: 'admin' } },
      'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
      'POST /api/auth/mfa/totp/start': inTurn(() => reason(403, 'reauth_required'), STARTED),
      [route]: answer.handler,
    })
    await press(SET_UP)
    type(label, '123456')
    await submit(form)
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await pass(ANSWER_TIMEOUT_MS)
    await expectUnknown(CHECK)
    await answer.give({})
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
  })

  it('"confirm it is you" when busy: unknown for a code, which may be spent; again for a password', async () => {
    await show(<TwoFactor />, {
      'GET /api/auth/session': { ...SIGNED_IN, user: { ...SIGNED_IN.user, role: 'admin' } },
      'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
      'POST /api/auth/mfa/totp/start': () => reason(403, 'reauth_required'),
      'POST /api/auth/reauth': busy,
      'POST /api/auth/reauth/totp': busy,
    })
    await press(SET_UP)
    type('Current password', 'a password')
    await submit('Confirm with password')
    expectKnown()
    expect(screen.getByText(/server is busy/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Current password').closest('form')!.querySelector('button')).toBeEnabled()
    type(LABEL, '123456')
    await submit('Confirm with code')
    await expectUnknown(CHECK)
  })

  it.each([
    ['late', NEVER],
    ['lost', LOST],
  ])('a check whose answer is %s can be left: the prompt closes and the action is not sent', async (_how, answer) => {
    const api = await show(<TwoFactor />, {
      'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
      'POST /api/auth/mfa/totp/start': () => reason(403, 'reauth_required'),
      'POST /api/auth/reauth': answer,
    })
    await press(SET_UP)
    type('Current password', 'a password')
    await submit('Confirm with password')
    await pass(ANSWER_TIMEOUT_MS)
    await expectUnknown(CHECK)
    await press('Cancel')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: SET_UP })).toBeEnabled()
    expect(api.to('POST', '/api/auth/mfa/totp/start')).toHaveLength(1)
  })

  it('a step-up whose answer is late can be left, and the answer that comes then sends nothing', async () => {
    const answer = later()
    const api = await show(<TwoFactor />, {
      'GET /api/auth/mfa': ON,
      'POST /api/auth/mfa/recovery-codes': () => reason(403, 'stepup_required'),
      'POST /api/auth/mfa/stepup': answer.handler,
    })
    await newCodes()
    type(LABEL, '123456')
    await press('Make new recovery codes')
    await pass(ANSWER_TIMEOUT_MS)
    await press('Cancel')
    await answer.give({})
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.to('POST', '/api/auth/mfa/recovery-codes')).toHaveLength(1)
  })

  function Write({ done }: { done: () => void }) {
    const write = useAdminWrite()
    const go = () => {
      let asked = false
      void write(() => {
        if (asked) return Promise.resolve(done())
        asked = true
        return Promise.reject(new ApiError(403, 'stepup_required', null, undefined))
      }, () => undefined).catch(() => undefined)
    }
    return <button onClick={go}>Write</button>
  }

  it('admin step-up: cannot be closed while the answer may come in time, and a late one lets the write run', async () => {
    const done = vi.fn()
    const answer = later()
    const api = await show(<StepUpProvider onMfaRequired={vi.fn()}><Write done={done} /></StepUpProvider>, {
      'POST /api/auth/mfa/stepup': answer.handler,
    })
    await press('Write')
    type(LABEL, '123456')
    await press('Continue')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await pass(ANSWER_TIMEOUT_MS)
    await expectUnknown(CHECK)
    type(LABEL, '654321')
    await enter(LABEL)
    expect(api.to('POST', '/api/auth/mfa/stepup')).toHaveLength(1)
    await answer.give({})
    expect(done).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('admin step-up: one with a late answer can be left, and that answer does not end the next one', async () => {
    const done = vi.fn()
    const answer = later()
    await show(<StepUpProvider onMfaRequired={vi.fn()}><Write done={done} /></StepUpProvider>, {
      'POST /api/auth/mfa/stepup': answer.handler,
    })
    await press('Write')
    type(LABEL, '123456')
    await press('Continue')
    await pass(ANSWER_TIMEOUT_MS)
    await press('Cancel')
    expect(screen.queryByRole('dialog')).toBeNull()
    await press('Write')
    await answer.give({})
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
    expect(done).not.toHaveBeenCalled()
  })

  it('admin step-up: says nothing when a newer sign-in dropped it', async () => {
    const answer = later()
    await show(<StepUpProvider onMfaRequired={vi.fn()}><Write done={vi.fn()} /></StepUpProvider>, {
      'POST /api/auth/mfa/stepup': answer.handler,
    })
    await press('Write')
    type(LABEL, '123456')
    await press('Continue')
    await pass(ANSWER_TIMEOUT_MS)
    await expectUnknown(CHECK)
    await sessionWrite('in', () => Promise.resolve())
    await answer.give({})
    expectKnown()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    ['a lost connection', LOST],
    ['a "busy", which may be from after the code was spent', busy],
  ])('admin step-up: says so after %s, and stays', async (_name, answer) => {
    await show(<StepUpProvider onMfaRequired={vi.fn()}><Write done={vi.fn()} /></StepUpProvider>, {
      'POST /api/auth/mfa/stepup': answer,
    })
    await press('Write')
    type(LABEL, '123456')
    await press('Continue')
    await expectUnknown(CHECK)
  })
})

describe('a server that is busy before it acts', () => {
  const BUSY = /server is busy/i

  it('new recovery codes and turning off can be tried again', async () => {
    await show(<TwoFactor />, {
      'GET /api/auth/mfa': ON,
      'POST /api/auth/mfa/recovery-codes': inTurn(busy, CODES),
      'DELETE /api/auth/mfa/totp': inTurn(busy, {}),
    })
    await newCodes()
    expectKnown()
    expect(screen.getByText(BUSY)).toBeInTheDocument()
    await newCodes()
    expect(screen.getByText('aaaa-1111')).toBeInTheDocument()
    for (const expected of [BUSY, null]) {
      await press('Remove two-factor')
      await press('Remove two-factor')
      expectKnown()
      if (expected !== null) expect(screen.getByText(expected)).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: SET_UP })).toBeEnabled()
  })
})
