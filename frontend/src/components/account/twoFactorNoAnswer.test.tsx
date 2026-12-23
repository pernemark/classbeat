import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { GuardProvider } from '../../auth/GuardProvider'
import { SessionProvider } from '../../auth/SessionContext'
import { AdminLayout } from '../../pages/admin/AdminLayout'
import { SIGNED_IN, fakeApi, reason, type Handler } from '../../test/fakeApi'
import { MfaPrompt, TwoFactor } from './TwoFactor'

// #1608: setting up two-factor could stop without a code. Whatever request of the way gets no
// answer, the page says so and the user can try again.

const NEVER: Handler = () => new Promise<never>(() => undefined)
const NO_ANSWER = 'The server did not answer in time. Try again.'
const STARTED = { secret: 'JBSWY3DPEHPK3PXP', otpauth_uri: 'otpauth://totp/x', qr_svg: '<svg/>', pending: 'sealed' }
const OFF = { totp_enabled: false, recovery_codes_left: 0 }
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
async function show(ui: React.ReactNode, routes: Record<string, Handler | object>) {
  const api = fakeApi({ 'GET /api/auth/session': SIGNED_IN, 'GET /api/auth/mfa': OFF, ...routes })
  render(
    <SessionProvider>
      <GuardProvider>{ui}</GuardProvider>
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
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a password' } })
    await press('Confirm with password')
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
  })

  it('confirming says so and keeps the key; a set-up that was taken after all starts again', async () => {
    await show(<TwoFactor />, {
      'POST /api/auth/mfa/totp/start': inTurn(STARTED, { ...STARTED, secret: 'SECONDKEY' }),
      'POST /api/auth/mfa/totp/confirm': inTurn(NEVER, () => reason(409, 'totp_changed')),
    })
    await press(SET_UP)
    fireEvent.change(screen.getByLabelText('Code from the app'), { target: { value: '123456' } })
    await press('Turn on two-factor')
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
    await press('Turn on two-factor')
    expect(screen.getByText('Your two-factor setup changed meanwhile. Start again.')).toBeInTheDocument()
    await press(SET_UP)
    expect(screen.getByText('SECONDKEY')).toBeInTheDocument()
    expect(screen.getByLabelText('Code from the app')).toHaveValue('')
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

describe('the code check after sign-in when a request gets no answer', () => {
  it('says so when the check gets none, and goes on when only the session read after it gets none', async () => {
    const onVerified = vi.fn()
    await show(<MfaPrompt onVerified={onVerified} />, {
      'GET /api/auth/session': inTurn(SIGNED_IN, NEVER),
      'POST /api/auth/mfa/verify': inTurn(NEVER, {}),
    })
    fireEvent.change(screen.getByLabelText('Authenticator or recovery code'), { target: { value: '123456' } })
    await press('Verify')
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    expect(onVerified).not.toHaveBeenCalled()
    await press('Verify')
    await pass(ANSWER_TIMEOUT_MS)
    expect(onVerified).toHaveBeenCalledTimes(1)
  })
})
