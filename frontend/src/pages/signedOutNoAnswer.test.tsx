import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { en, type CatalogueKey } from '../i18n/en'
import { SIGNED_IN, reason, type Handler } from '../test/fakeApi'
import { firstThen, later, lost, never, open, pass, press, settle } from '../test/openApp'

// #1650: every form a signed-out visitor can send, when its answer is late, lost or a proxy's error. What
// each server route does with a second send is in the table of the pull request, with file and line.

const goToProvider = vi.hoisted(() => vi.fn())
vi.mock('../lib/navigation', () => ({ goToProvider }))

const ANON = { 'GET /api/auth/session': { authenticated: false, csrf_token: 'a' }, 'GET /api/auth/oauth/providers': { providers: [] } }
const BACK = 'https://player.example/oidc/callback?code=abc'

const say = (key: CatalogueKey, params: Record<string, string> = {}) =>
  Object.entries(params).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), en[key] as string)

const type = (label: string | RegExp, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

interface Form {
  name: string
  url: string
  routes?: Record<string, Handler | object>
  fill?: () => void
  button: string
  path: string
  text: string
  /** What the page shows once the answer comes. */
  done: () => void
  answer?: object
  /** The button works again while the outcome is unknown. */
  repeat: boolean
  /** Refused after an unknown try because the link is used up. */
  used?: string
}

const shows = (key: CatalogueKey) => () => {
  expect(screen.getByText(say(key))).toBeInTheDocument()
}

const FORMS: Form[] = [
  {
    name: 'sign-up',
    url: '/en/signup',
    fill: () => {
      type('Invite code', 'BETA-1')
      type('Email', 'rider@example.test')
      type('Password', 'correct horse battery')
    },
    button: say('auth.createAccountSubmit'),
    path: '/api/auth/signup',
    text: say('unknown.signUp'),
    done: shows('signup.sent'),
    repeat: true,
  },
  {
    name: 'sign-up confirmation',
    url: '/en/signup/confirm#token=tok',
    button: say('confirm.submit'),
    path: '/api/auth/signup/confirm',
    text: say('unknown.confirm', { button: say('confirm.submit') }),
    done: shows('confirm.done'),
    repeat: true,
    used: say('unknown.confirm.used'),
  },
  {
    name: 'provider e-mail',
    url: '/en/signin/email',
    routes: { 'GET /api/auth/oauth/pending': { pending: true, provider: 'github', awaiting_email: true } },
    fill: () => {
      type('Email', 'rider@example.test')
    },
    button: say('providerEmail.submit'),
    path: '/api/auth/oauth/pending/email',
    text: say('unknown.providerEmail', { provider: 'GitHub' }),
    done: () => {
      expect(screen.getByText(/rider@example.test/)).toBeInTheDocument()
    },
    repeat: false,
  },
  {
    name: 'invite request',
    url: '/en/signup?request=invite',
    fill: () => {
      type('Email', 'rider@example.test')
      fireEvent.click(screen.getByRole('radio', { name: 'Yes' }))
    },
    button: say('inviteRequest.submit'),
    path: '/api/auth/invite-request',
    text: say('unknown.invite'),
    done: shows('inviteRequest.sent'),
    repeat: true,
  },
  {
    name: 'reset request',
    url: '/en/reset',
    fill: () => {
      type('Email', 'rider@example.test')
    },
    button: say('reset.send'),
    path: '/api/auth/password/reset/request',
    text: say('unknown.reset.request'),
    done: shows('reset.sent'),
    repeat: true,
  },
  {
    name: 'new password',
    url: '/en/reset#token=tok',
    routes: { 'POST /api/auth/password/reset/info': { methods: [], passkeys: [] } },
    fill: () => {
      type('New password', 'correct horse battery')
    },
    button: say('reset.submit'),
    path: '/api/auth/password/reset/complete',
    text: say('unknown.reset.change', { button: say('reset.submit') }),
    done: shows('reset.changed'),
    repeat: true,
    used: say('unknown.reset.used'),
  },
  {
    name: 'e-mail revert',
    url: '/en/email-revert#token=tok',
    button: say('emailRevert.confirm'),
    path: '/api/auth/email/revert',
    text: say('unknown.emailRevert', { button: say('emailRevert.confirm') }),
    done: shows('emailRevert.done'),
    repeat: true,
    used: say('unknown.emailRevert.used'),
  },
  {
    name: 'unsubscribe',
    url: '/en/unsubscribe#token=tok&all=all-token',
    button: say('unsub.stopAll'),
    path: '/api/mail/unsubscribe/confirm',
    text: say('unknown.unsubscribe'),
    done: shows('unsub.doneAll'),
    repeat: true,
  },
  {
    name: 'player consent',
    url: '/en/player-consent?r=0b6f1c1e-6a3f-4c0e-9d8a-2f1d3c4b5a69',
    routes: { 'GET /api/auth/session': SIGNED_IN },
    button: say('playerConsent.allow'),
    path: '/oidc/authorize/consent',
    text: say('unknown.consent'),
    answer: { redirect: BACK },
    done: () => {
      expect(goToProvider).toHaveBeenCalledExactlyOnceWith(BACK)
    },
    repeat: false,
  },
]

beforeEach(() => {
  vi.useFakeTimers()
  goToProvider.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function show(form: Form, answer: Handler | object) {
  const api = await open(form.url, { ...ANON, ...form.routes, [`POST ${form.path}`]: answer })
  form.fill?.()
  await settle()
  return { sent: () => api.to('POST', form.path).length }
}
const button = (form: Form) => screen.queryByRole('button', { name: form.button })

describe.each(FORMS)('$name with no answer', (form) => {
  const expectUnknown = () => {
    expect(screen.getByRole('alert')).toHaveTextContent(form.text)
    if (form.repeat) expect(button(form)).toBeEnabled()
    else expect(button(form) === null || button(form)?.matches(':disabled')).toBe(true)
  }

  it('waits until the deadline without a second send, then says what may have happened', async () => {
    const { sent } = await show(form, never)
    await press(form.button)
    expect(button(form)).toBeDisabled()
    fireEvent.click(button(form) as HTMLElement)
    const box = button(form)?.closest('form')
    if (box) fireEvent.submit(box) // Enter in a field does not ask the button
    await pass(ANSWER_TIMEOUT_MS - 1000)
    expect(sent()).toBe(1)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await pass(1000)
    expectUnknown()
    expect(sent()).toBe(1)
  })

  it.each([
    ['the connection breaks', lost],
    ['a proxy answers for the server', () => reason(504, 'gateway')],
    ['the server fails', () => reason(500, 'boom')],
  ])('says the same when %s', async (_, answer) => {
    const { sent } = await show(form, answer)
    await press(form.button)
    expect(sent()).toBe(1)
    expectUnknown()
  })

  it('uses an answer that still comes', async () => {
    const answer = later()
    await show(form, answer.handler)
    await press(form.button)
    await pass(ANSWER_TIMEOUT_MS)
    await answer.give(form.answer ?? {})
    form.done()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it.runIf(form.repeat)('sends once more, and an old answer does not speak for the new try', async () => {
    const answers = later()
    const { sent } = await show(form, answers.handler)
    await press(form.button)
    await pass(ANSWER_TIMEOUT_MS)
    await press(form.button)
    expect(sent()).toBe(2)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(button(form)).toBeDisabled()
    await answers.give(reason(429, 'rate_limited'), 0)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(button(form)).toBeDisabled()
    await answers.give(form.answer ?? {}, 1)
    form.done()
  })

  it.runIf(form.used !== undefined)('explains a link that the first try may have used up, and only then', async () => {
    const refused = reason(400, 'invalid_token')
    await show(form, firstThen(lost, refused))
    await press(form.button)
    await press(form.button)
    expect(screen.getByRole('alert')).toHaveTextContent(form.used ?? '')
    cleanup()
    await show(form, refused)
    await press(form.button)
    expect(screen.getByRole('alert')).toHaveTextContent(say('error.reason.invalid_token'))
    expect(screen.queryByText(form.used ?? '')).toBeNull()
  })
})

it.each([['an unknown outcome', lost], ['a refusal', reason(400, 'invalid_token')]])('the sign-up confirmation has one way to sign in after %s', async (_, answer) => {
  const form = FORMS.find((one) => one.name === 'sign-up confirmation') as Form
  await show(form, answer)
  await press(form.button)
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: say('confirm.title') })).getAllByRole('link', { name: say('auth.signIn') })).toHaveLength(1)
})

describe('the e-mail change with no answer looks at the address of the account', () => {
  const form = { name: '', url: '/en/email-change#token=tok', button: say('emailChange.confirm'), path: '/api/auth/email/confirm', text: '', done: () => undefined, repeat: true }
  const CHANGED = { ...SIGNED_IN, user: { ...SIGNED_IN.user, email: 'new@example.test' } }
  const notice = () => screen.getByTestId('unknown-outcome')
  /** What the session read answers: the test changes it. */
  let session: Handler | object
  const read: Handler = (body, headers) => (typeof session === 'function' ? (session as Handler)(body, headers) : session)
  const start = (answer: Handler | object) => {
    session = SIGNED_IN
    return show({ ...form, routes: { 'GET /api/auth/session': read } }, answer)
  }

  it('says that it was changed when the account has the new address', async () => {
    await start(lost)
    session = CHANGED
    await press(form.button)
    expect(screen.getByText(say('emailChange.changed', { email: 'new@example.test' }))).toBeInTheDocument()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('says that it was not, and may be tried again, when it has the old one', async () => {
    const { sent } = await start(never)
    await press(form.button)
    fireEvent.click(screen.getByRole('button', { name: form.button }))
    await pass(ANSWER_TIMEOUT_MS)
    expect(sent()).toBe(1)
    expect(notice()).toHaveTextContent(say('unknown.emailChange.not', { email: 'ann@example.test', button: form.button }))
    await press(form.button)
    expect(sent()).toBe(2)
  })

  it('offers only another look while the session cannot be read', async () => {
    await start(lost)
    session = () => reason(500, 'boom')
    await press(form.button)
    expect(notice()).toHaveTextContent(say('unknown.emailChange.unread', { check: 'Check again' }))
    expect(screen.getByRole('button', { name: form.button })).toBeDisabled()
    session = CHANGED
    await press('Check again')
    expect(screen.getByText(say('emailChange.changed', { email: 'new@example.test' }))).toBeInTheDocument()
  })

  it('explains a link that the first try may have used up', async () => {
    await start(firstThen(lost, reason(400, 'invalid_token')))
    await press(form.button)
    await press(form.button)
    expect(screen.getByRole('alert')).toHaveTextContent(say('unknown.emailChange.used'))
  })

  it('says nothing about another account that signed in meanwhile', async () => {
    await start(lost)
    session = { ...SIGNED_IN, user: { id: 'u2', email: 'bo@example.test', role: 'user' } }
    await press(form.button)
    expect(screen.queryByText(/Your account now uses/)).toBeNull()
  })
})

describe('the link of a password reset', () => {
  const INFO = 'POST /api/auth/password/reset/info'
  const url = '/en/reset#token=tok'

  it('is looked up with a deadline, and again when asked: a look does not use it up', async () => {
    await open(url, { ...ANON, [INFO]: firstThen(never, { methods: [], passkeys: [] }) })
    expect(screen.getByText(say('reset.checking'))).toBeInTheDocument()
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByRole('alert')).toHaveTextContent('The server did not answer in time.')
    await press('Try again')
    expect(screen.getByLabelText('New password')).toBeInTheDocument()
  })

  it('offers a new link when the server refuses this one', async () => {
    await open(url, { ...ANON, [INFO]: reason(400, 'invalid_token') })
    expect(screen.getByRole('alert')).toHaveTextContent(say('error.reason.invalid_token'))
    expect(screen.getByRole('link', { name: say('reset.newLink') })).toHaveAttribute('href', '/en/reset')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})

describe('a form with the security check', () => {
  it.each(['reset request', 'invite request', 'sign-up', 'provider e-mail'])('gets a new token once the first is spent, however it was lost (%s)', async (name) => {
    const form = FORMS.find((one) => one.name === name) as Form
    const withCheck = { authenticated: false, csrf_token: 'a', captcha: { fake: true } }
    const api = await open(form.url, { ...ANON, ...form.routes, 'GET /api/auth/session': withCheck, [`POST ${form.path}`]: () => reason(429, 'rate_limited') })
    form.fill?.()
    const tokens: unknown[] = []
    for (let i = 0; i < 2; i++) {
      expect(button(form)).toBeDisabled()
      fireEvent.click(screen.getByTestId('captcha-fake'))
      await press(form.button)
      tokens.push((api.to('POST', form.path)[i]?.body as { captcha_token: string }).captcha_token)
    }
    expect(tokens[0]).toMatch(/^fake-pass-/)
    expect(tokens[1]).not.toBe(tokens[0])
  })
})
