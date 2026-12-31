import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SIGNED_IN, json, reason } from '../test/fakeApi'
import { BASE, WAITS, anotherPage, pressAnd, prompt, type Asking, type Wait } from '../test/guardLeaving'
import { setWidth } from '../test/layout'
import { open, pass, settle } from '../test/openApp'
import { CREATION_OPTIONS, credential, installPasskeys, uninstallPasskeys } from '../test/passkeyMock'

// Every action that can ask for a confirmation (#1696): the prompt names it, and it is over once the user has
// left what asked. The list is compared with the source below, so a new caller has to be added here.

const goToProvider = vi.hoisted(() => vi.fn<(url: string) => void>())
vi.mock('../lib/navigation', () => ({ goToProvider }))

beforeEach(() => {
  vi.useFakeTimers()
  setWidth(1280)
  installPasskeys({ result: credential() })
  goToProvider.mockClear()
})
afterEach(() => {
  uninstallPasskeys()
  vi.useRealTimers()
})

async function press(name: string, nth = 0) {
  fireEvent.click(screen.getAllByRole('button', { name })[nth] as HTMLElement)
  await settle()
}
/** Presses a button in the dialog that is open. */
async function pressIn(dialog: string, name: string) {
  fireEvent.click(within(screen.getByRole('dialog', { name: dialog })).getByRole('button', { name }))
  await settle()
}
function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

const SECURITY = '/en/account#security'
const DATA = '/en/account#data'
const CLIENT = '0123456789abcdef0123456789ABCDEF'
const PASSKEY = { id: 'p1', label: 'Desk', transports: ['internal'], synced: false, created_at: '2026-10-20T10:00:00Z', last_used_at: null }
const PASSKEYS = { 'GET /api/auth/passkeys': { passkeys: [PASSKEY], enabled: true, max: 10 } }
const MFA_ON = { 'GET /api/auth/mfa': { totp_enabled: true, recovery_codes_left: 8 } }
const TOTP = { pending: 'pending-1', qr_svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', secret: 'the typed key', otpauth_uri: 'otpauth://x' }
const google = (linked: boolean) => ({
  'GET /api/auth/identities': {
    identities: linked ? [{ id: 'i1', provider: 'google', email: null, created_at: '2026-10-20T10:00:00Z' }] : [],
    has_password: true,
    available: ['google'],
  },
})
const connection = (provider: string, status = 'connected') => ({
  id: 'c0000000-0000-4000-8000-000000000001',
  provider,
  status,
  last_error: null,
  connected_at: '2026-11-06T10:00:00Z',
  last_used_at: null,
  expires_at: null,
  account: null,
})
const linked = (...connections: object[]) => ({
  'GET /api/connections': { connections, swedebeat: { enabled: true, available: true, uses_swedebeat: connections.length > 0 } },
  'PUT /api/connections/swedebeat/preference': (body: unknown) => body as object,
})
const spotify = (status: string, more: object = {}) => ({
  'GET /api/connections/spotify': {
    status,
    client_id: status === 'not_connected' ? null : CLIENT,
    last_error: null,
    last_error_message: null,
    callback_url: 'http://127.0.0.1:8000/oauth/spotify/callback',
    pool_consent: false,
    consent_version: null,
    consent_text: 'One working playlist.',
    song_picking_enabled: true,
    preview_granted: false,
    ...more,
  },
})
const player = (status: string) => ({
  'GET /api/connections/player': { status, last_error: null, connected_at: null, link_enabled: true },
})
const REQUEST = '0b6f1c1e-6a3f-4c0e-9d8a-2f1d3c4b5a69'

async function fillMowl() {
  await press('Connect MOWL')
  type('MOWL email', 'rider@example.test')
  type('MOWL password', 'pw')
  await pressIn('Connect MOWL', 'Connect MOWL')
}
async function fillSwedebeat(opener: string, button: string) {
  await press(opener)
  type('Swedebeat email', 'rider@example.test')
  type('Swedebeat password', 'pw')
  fireEvent.click(screen.getByRole('checkbox', { name: 'I understand' }))
  await pressIn('Connect Swedebeat', button)
}
const startWizard = (button: string) => async () => {
  type('Spotify Client ID', CLIENT)
  await pressIn('Spotify', button)
}

/** Closing the dialog, or folding the form away, while the page stays. */
const closeDialog = (name: string) => async () => {
  const dialog = screen.getByRole('dialog', { name, hidden: true })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close', hidden: true }))
  await settle()
}

interface Caller extends Asking {
  /** The file that calls the guard, under `src/`. */
  file: string
  /** It takes something away: the button of its prompt is the `danger` one. */
  destroys?: true
  /** Another way than leaving the page. */
  close?: () => Promise<void>
}

const CALLERS: Record<string, Caller> = {
  'change the email': {
    file: 'components/account/ChangeEmail.tsx',
    url: SECURITY,
    write: 'POST /api/auth/email/change',
    words: 'Change your email to new@example.test',
    act: async () => {
      await press('Change')
      type('New email address', 'new@example.test')
      await press('Change email')
    },
    close: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Change', hidden: true }))
      await settle()
    },
  },
  'change the password': {
    file: 'components/account/Credentials.tsx',
    url: SECURITY,
    write: 'POST /api/auth/password/change',
    words: 'Save your new password',
    act: async () => {
      type('New password', 'a long enough one')
      type('Repeat the new password', 'a long enough one')
      await press('Save password')
    },
  },
  'delete the account': {
    destroys: true,
    file: 'components/account/DeleteAccount.tsx',
    url: DATA,
    write: 'POST /api/account/delete',
    words: 'Delete the account ann@example.test',
    act: async () => {
      await press('Delete my account')
      type('Your email', 'ann@example.test')
      await press('Delete for good')
    },
  },
  'download my data': {
    file: 'components/account/ExportData.tsx',
    url: DATA,
    write: 'POST /api/account/export',
    words: 'Download my data',
    act: () => press('Download my data'),
  },
  'add a passkey': {
    file: 'components/account/Passkeys.tsx',
    url: SECURITY,
    write: 'POST /api/auth/passkeys/register/start',
    words: 'Add a passkey',
    act: () => press('Add a passkey'),
  },
  'rename a passkey': {
    file: 'components/account/Passkeys.tsx',
    url: SECURITY,
    write: 'PATCH /api/auth/passkeys/p1',
    words: 'Rename the passkey Desk',
    routes: PASSKEYS,
    act: async () => {
      await press('Rename Desk')
      type('Name', 'Office')
      await press('Save')
    },
  },
  'remove a passkey': {
    destroys: true,
    file: 'components/account/Passkeys.tsx',
    url: SECURITY,
    write: 'DELETE /api/auth/passkeys/p1',
    words: 'Remove the passkey Desk',
    routes: PASSKEYS,
    act: async () => {
      await press('Remove Desk')
      await pressIn('Remove the passkey Desk', 'Remove Desk')
    },
  },
  'unlink a provider': {
    destroys: true,
    file: 'components/account/SignInMethods.tsx',
    url: SECURITY,
    write: 'DELETE /api/auth/identities/i1',
    words: 'Unlink Google',
    routes: google(true),
    act: async () => {
      await press('Unlink Google')
      await pressIn('Unlink Google', 'Unlink Google')
    },
  },
  'link a provider': {
    file: 'components/account/SignInMethods.tsx',
    url: SECURITY,
    write: 'POST /api/auth/oauth/google/start',
    words: 'Link Google',
    routes: google(false),
    act: () => press('Link Google'),
  },
  'set up two-factor': {
    file: 'components/account/TotpEnroll.tsx',
    url: SECURITY,
    write: 'POST /api/auth/mfa/totp/start',
    words: 'Set up authenticator',
    act: () => press('Set up authenticator'),
  },
  'turn two-factor on': {
    file: 'components/account/TotpEnroll.tsx',
    url: SECURITY,
    write: 'POST /api/auth/mfa/totp/confirm',
    words: 'Turn on two-factor',
    routes: { 'POST /api/auth/mfa/totp/start': TOTP },
    ready: () => press('Set up authenticator'),
    act: async () => {
      type('Code from the app', '123456')
      await press('Turn on two-factor')
    },
  },
  'make new recovery codes': {
    destroys: true,
    file: 'components/account/TwoFactor.tsx',
    url: SECURITY,
    write: 'POST /api/auth/mfa/recovery-codes',
    asks: 'code',
    words: 'Make new recovery codes',
    routes: MFA_ON,
    act: async () => {
      await press('New recovery codes')
      await pressIn('New recovery codes', 'Make new recovery codes')
    },
  },
  'turn two-factor off': {
    destroys: true,
    file: 'components/account/TwoFactor.tsx',
    url: SECURITY,
    write: 'DELETE /api/auth/mfa/totp',
    asks: 'code',
    words: 'Remove two-factor',
    routes: MFA_ON,
    act: async () => {
      await press('Remove two-factor')
      await press('Remove two-factor')
    },
  },
  'connect MOWL': {
    file: 'components/account/connections/MowlDialog.tsx',
    url: '/en/account',
    write: 'POST /api/connections/mowl',
    words: 'Connect MOWL',
    act: fillMowl,
    close: closeDialog('Connect MOWL'),
  },
  'connect MOWL with a code': {
    file: 'components/account/MowlQr.tsx',
    url: '/en/account',
    write: 'POST /api/connections/mowl/qr',
    words: 'Show the code for the MOWL app',
    routes: { 'GET /api/connections': { connections: [], mowl_qr_enabled: true } },
    act: () => press('Connect MOWL'),
    close: closeDialog('Connect MOWL'),
  },
  'disconnect MOWL': {
    destroys: true,
    file: 'components/account/connections/ConnectionsList.tsx',
    url: '/en/account',
    write: 'DELETE /api/connections/mowl',
    words: 'Disconnect MOWL',
    routes: linked(connection('mowl')),
    act: async () => {
      await press('Disconnect MOWL')
      await press('Yes, disconnect MOWL')
    },
  },
  'connect Swedebeat': {
    file: 'components/account/connections/SwedebeatDialog.tsx',
    url: '/en/account',
    write: 'POST /api/connections/swedebeat',
    words: 'Connect Swedebeat',
    routes: linked(),
    act: () => fillSwedebeat('Connect Swedebeat', 'Connect Swedebeat'),
    close: closeDialog('Connect Swedebeat'),
  },
  'disconnect Swedebeat': {
    destroys: true,
    file: 'components/account/connections/ConnectionsList.tsx',
    url: '/en/account',
    write: 'DELETE /api/connections/swedebeat',
    words: 'Disconnect Swedebeat',
    routes: linked(connection('swedebeat')),
    act: async () => {
      await press('Disconnect Swedebeat')
      await press('Yes, disconnect Swedebeat')
    },
  },
  'connect Spotify': {
    file: 'components/account/Spotify.tsx',
    url: '/en/account/spotify',
    write: 'POST /api/connections/spotify/start',
    words: 'Connect Spotify',
    routes: spotify('not_connected'),
    act: startWizard('Connect Spotify'),
    close: closeDialog('Spotify'),
  },
  'connect Spotify again': {
    file: 'components/account/Spotify.tsx',
    url: '/en/account/spotify',
    write: 'POST /api/connections/spotify/start',
    words: 'Connect Spotify again',
    routes: spotify('needs_reconnect'),
    act: startWizard('Connect Spotify again'),
  },
  'switch the Spotify account': {
    destroys: true,
    file: 'components/account/Spotify.tsx',
    url: '/en/account/spotify?result=account_changed',
    write: 'POST /api/connections/spotify/start',
    words: 'Switch to another Spotify account',
    routes: spotify('needs_reconnect'),
    act: async () => {
      type('Spotify Client ID', CLIENT)
      const form = screen.getByLabelText('Spotify Client ID').closest('form') as HTMLFormElement
      fireEvent.submit(form)
      await settle()
    },
  },
  'change the Spotify Client ID': {
    destroys: true,
    file: 'components/account/Spotify.tsx',
    url: '/en/account/spotify',
    write: 'POST /api/connections/spotify/start',
    words: 'Change Client ID',
    routes: spotify('connected'),
    act: async () => {
      await press('Change Client ID')
      await press('Continue')
      type('Spotify Client ID', 'f'.repeat(32))
      fireEvent.submit(screen.getByLabelText('Spotify Client ID').closest('form') as HTMLFormElement)
      await settle()
    },
  },
  'turn the Spotify preview on': {
    file: 'components/account/Spotify.tsx',
    url: '/en/account/spotify',
    write: 'POST /api/connections/spotify/start',
    words: 'Enable listening preview',
    routes: spotify('connected'),
    act: () => press('Enable listening preview'),
  },
  'disconnect Spotify': {
    destroys: true,
    file: 'components/account/Spotify.tsx',
    url: '/en/account/spotify',
    write: 'DELETE /api/connections/spotify',
    words: 'Disconnect Spotify',
    routes: spotify('connected'),
    act: async () => {
      await pressIn('Spotify', 'Disconnect Spotify')
      await press('Yes, disconnect Spotify')
    },
    close: closeDialog('Spotify'),
  },
  'allow the working playlist': {
    file: 'components/account/ConsentSwitch.tsx',
    url: '/en/account/spotify',
    write: 'PUT /api/connections/spotify/pool-consent',
    words: 'Allow the working playlist',
    routes: spotify('connected'),
    act: () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Allow the working playlist' }))
    },
  },
  'revoke the working playlist': {
    destroys: true,
    file: 'components/account/ConsentSwitch.tsx',
    url: '/en/account/spotify',
    write: 'DELETE /api/connections/spotify/pool-consent',
    words: 'Revoke the consent for the working playlist',
    routes: spotify('connected', { pool_consent: true }),
    act: async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Allow the working playlist' }))
      await press('Revoke consent')
    },
  },
  'connect the player': {
    file: 'components/account/connections/PlayerConnection.tsx',
    url: '/en/account/player',
    write: 'POST /api/connections/player/start',
    words: 'Connect classbeat-player',
    routes: player('not_connected'),
    act: () => pressIn('classbeat-player', 'Connect classbeat-player'),
    close: closeDialog('classbeat-player'),
  },
  'reconnect the player': {
    file: 'components/account/connections/PlayerConnection.tsx',
    url: '/en/account/player',
    write: 'POST /api/connections/player/start',
    words: 'Reconnect classbeat-player',
    routes: player('needs_reconnect'),
    act: () => pressIn('classbeat-player', 'Reconnect classbeat-player'),
  },
  'disconnect the player': {
    destroys: true,
    file: 'components/account/connections/PlayerConnection.tsx',
    url: '/en/account/player',
    write: 'DELETE /api/connections/player',
    words: 'Disconnect classbeat-player',
    routes: player('connected'),
    act: async () => {
      await pressIn('classbeat-player', 'Disconnect classbeat-player')
      await press('Yes, disconnect')
    },
    close: closeDialog('classbeat-player'),
  },
  'allow the player to sign in': {
    file: 'pages/PlayerConsentPage.tsx',
    url: `/en/player-consent?r=${REQUEST}`,
    write: 'POST /oidc/authorize/consent',
    words: 'Sign in to classbeat-player',
    act: () => press('Allow'),
  },
  'refuse the player the sign-in': {
    file: 'pages/PlayerConsentPage.tsx',
    url: `/en/player-consent?r=${REQUEST}`,
    write: 'POST /oidc/authorize/consent',
    words: 'Cancel the sign-in to classbeat-player',
    act: () => press('Cancel'),
  },
}

const names = Object.keys(CALLERS)
const caller = (name: string) => CALLERS[name] as Caller
const notDone = (words: string) => `Not carried out this time, because the page or dialog closed first: ${words}.`

/** Not sent (again), no prompt, and the user is told. */
async function expectOver(asking: Caller, wait: Wait, leave: () => Promise<void>) {
  const { shown, before, sent } = await pressAnd(asking, wait, leave)
  const at = WAITS.indexOf(wait)
  expect(before).toBe(at === 0 ? 0 : 1)
  expect(shown !== null).toBe(at > 1)
  expect(sent()).toBe(1) // the first one, which may need no confirmation, goes out all the same
  expect(prompt(asking.asks)).toBeNull()
  await pass(150)
  expect(screen.getByText(notDone(asking.words))).toBeInTheDocument()
  expect(goToProvider).not.toHaveBeenCalled()
}

describe('the list of what can ask for a confirmation', () => {
  it('has every file that uses the guard', () => {
    const sources = import.meta.glob<string>('../{components,pages,hooks,auth,library,class}/**/*.{ts,tsx}', {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    const files = Object.entries(sources)
      .filter(([path, text]) => !path.includes('.test.') && /\buseGuard\(/.test(text) && !path.endsWith('/prompts.ts'))
      .map(([path]) => path.replace('../', ''))
    expect(files.length).toBeGreaterThan(10)
    expect([...new Set(names.map((name) => caller(name).file))].sort()).toEqual(files.sort())
  })
})

describe('the prompt says what is confirmed', () => {
  it.each(names)('%s: in its text and on its button, and it is sent again after the confirmation', async (name) => {
    const asking = caller(name)
    let text: string | null = null
    let buttons: HTMLElement[] = []
    const { sent } = await pressAnd(asking, 'the check of what was typed', async () => {
      const shown = prompt(asking.asks)
      text = shown?.textContent ?? null
      buttons = shown === null ? [] : within(shown).getAllByRole('button', { name: asking.words })
      await settle()
    })
    expect(text).toContain(`You asked for this: ${asking.words}.`)
    expect(buttons).toHaveLength(1)
    // The `danger` button is the one with the warning icon (ui.test.tsx).
    expect(buttons[0]?.querySelector('.lucide-triangle-alert') != null).toBe(asking.destroys === true)
    expect(sent()).toBe(2)
    expect(prompt(asking.asks)).toBeNull()
    await pass(150)
    expect(screen.queryByText(notDone(asking.words))).toBeNull()
  })
})

describe('leaving the page ends what was not confirmed', () => {
  describe.each(names)('%s', (name) => {
    it.each(WAITS)('during %s', async (wait) => {
      await expectOver(caller(name), wait, anotherPage)
    })
  })
})

describe('closing the dialog that asked ends it too', () => {
  const closing = names.filter((name) => caller(name).close !== undefined)
  describe.each(closing)('%s', (name) => {
    const asking = caller(name)
    it.each(WAITS.slice(1))('during %s', async (wait) => {
      await expectOver(asking, wait, asking.close as () => Promise<void>)
    })
  })
})

describe('what an action leaves behind', () => {
  it.each(['connect Spotify', 'connect the player', 'link a provider'])(
    '%s: an address that comes after the page was left is not followed',
    async (name) => {
      const asking = caller(name)
      const url = 'https://provider.example.test/start'
      const answer = { authorize_url: url, link_url: url, authorization_url: url, url }
      let give!: (value: unknown) => void
      const slow = () =>
        new Promise((resolve) => {
          give = resolve
        })
      await open(asking.url, {
        ...BASE,
        ...asking.routes,
        [asking.write]: slow,
      })
      await asking.act()
      await anotherPage()
      give(json(answer))
      await settle()
      expect(goToProvider).not.toHaveBeenCalled()
    },
  )

  it('Swedebeat: the preference goes back when the page is left with the prompt open', async () => {
    const { api } = await pressAnd(caller('connect Swedebeat'), 'the open prompt', anotherPage)
    expect(api.to('PUT', '/api/connections/swedebeat/preference').map((call) => call.body)).toEqual([
      { uses_swedebeat: true },
      { uses_swedebeat: false },
    ])
  })

  it('a passkey made after the user left is not sent, and its manager may drop it', async () => {
    const fake = installPasskeys({ result: credential(), signals: true })
    let made!: (value: unknown) => void
    fake.create.mockReturnValue(new Promise((resolve) => { made = resolve }))
    let starts = 0
    const api = await open(SECURITY, {
      'GET /api/auth/session': { ...SIGNED_IN, passkeys: true },
      ...BASE,
      'POST /api/auth/reauth': { status: 'ok' },
      'POST /api/auth/passkeys/register/start': () => (starts++ === 0 ? reason(403, 'reauth_required') : { publicKey: CREATION_OPTIONS }),
      'POST /api/auth/passkeys/register/finish': { ok: true },
    })
    await press('Add a passkey')
    fireEvent.change(within(prompt() as HTMLElement).getByLabelText('Current password'), { target: { value: 'pw' } })
    fireEvent.click(within(prompt() as HTMLElement).getByRole('button', { name: 'Add a passkey' }))
    await settle()
    expect(fake.create).toHaveBeenCalledTimes(1)
    await anotherPage()
    made(credential())
    await settle()
    expect(api.to('POST', '/api/auth/passkeys/register/finish')).toHaveLength(0)
    expect(fake.signalUnknownCredential).toHaveBeenCalledWith({ rpId: 'classbeat.test', credentialId: 'cred-1' })
  })
})
