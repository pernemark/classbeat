import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { SIGNED_IN, reason, type Handler } from '../../test/fakeApi'
import { firstThen, later, lost, open, pass, press, settle } from '../../test/openApp'

// #1651: a password change and a request to change the address, when the answer is late or lost. Neither
// shows in anything the page can read, so it says what may be true and what is safe to do.

const PASSWORD = 'POST /api/auth/password/change'
const EMAIL = 'POST /api/auth/email/change'

async function show(routes: Record<string, Handler | object>) {
  const api = await open('/en/account#security', {
    'GET /api/auth/session': SIGNED_IN,
    'GET /api/auth/oauth/providers': { providers: [] },
    'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
    'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
    'GET /api/auth/sessions': [],
    ...routes,
  })
  return (path: string) => api.to('POST', path.slice(5))
}
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const type = (label: string, value: string) => {
  fireEvent.change(field(label), { target: { value } })
}
const notice = () => screen.getByTestId('unknown-outcome')

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a new password with no answer', () => {
  const NEW = 'a long new password'
  const fill = (value = NEW) => {
    type('New password', value)
    type('Repeat the new password', value)
  }
  const save = () => press('Save password')

  it('says that it may be saved and what then holds, waits, and uses the late answer', async () => {
    const answer = later()
    const sent = await show({ [PASSWORD]: answer.handler })
    fill()
    await save()
    await pass(ANSWER_TIMEOUT_MS)
    expect(notice()).toHaveTextContent('The new password may already be saved. Stay on this page')
    expect(notice()).toHaveTextContent('only the new password works now, and your other devices are signed out')
    expect(screen.getByRole('button', { name: 'Save password' })).toBeDisabled()
    type('New password', 'typed since')
    await answer.give({})
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByText(/Password saved/)).toBeInTheDocument()
    expect(field('New password').value).toBe('typed since')
    expect(field('Repeat the new password').value).toBe('')
    expect(sent(PASSWORD)).toHaveLength(1)
  })

  it('keeps what was typed when the answer is lost, so the same one can be saved again', async () => {
    const sent = await show({ [PASSWORD]: firstThen(lost, {}) })
    fill()
    await save()
    expect(notice()).toHaveTextContent('Save it once more to be sure')
    expect(screen.queryByText(/Password saved/)).toBeNull()
    await save()
    expect(screen.getByText(/Password saved/)).toBeInTheDocument()
    expect(sent(PASSWORD).map((call) => call.body)).toEqual([{ new_password: NEW }, { new_password: NEW }])
    expect(field('New password').value).toBe('')
  })

  it('a refusal leaves no doubt', async () => {
    await show({ [PASSWORD]: () => reason(422, 'password_too_short') })
    fill()
    await save()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})

describe('a new address with no answer', () => {
  const ask = async (address: string) => {
    if (screen.queryByLabelText('New email address') === null) await press('Change')
    type('New email address', address)
    await press('Change email')
  }

  it('says the same whatever the address is, names it, and lets it be asked again', async () => {
    const sent = await show({ [EMAIL]: firstThen(lost, {}) })
    await ask('new@example.test')
    expect(notice()).toHaveTextContent('we cannot tell whether your request arrived. A mail may be on its way to new@example.test')
    expect(notice().textContent).not.toMatch(/taken|exists|already|in use/i)
    await ask('new@example.test')
    expect(sent(EMAIL)).toHaveLength(2)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('keeps the notice when the form is folded away, and still says when the answer comes', async () => {
    const answer = later()
    await show({ [EMAIL]: answer.handler })
    await ask('new@example.test')
    await pass(ANSWER_TIMEOUT_MS)
    await press('Cancel')
    expect(notice()).toHaveTextContent('new@example.test')
    screen.getByRole('button', { name: 'Save password' }).focus()
    await answer.give({})
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByText(/new@example.test/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save password' })).toHaveFocus()
  })

  it('does not close the form over another address that is being typed', async () => {
    const answer = later()
    await show({ [EMAIL]: answer.handler })
    await ask('new@example.test')
    await pass(ANSWER_TIMEOUT_MS)
    type('New email address', 'other@example.test')
    await answer.give({})
    await settle()
    expect(field('New email address').value).toBe('other@example.test')
  })
})
