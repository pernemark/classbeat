import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS, PROVIDER_READ_TIMEOUT_MS } from '../api/deadline'
import { CLASS_PATH, MOWL_CONNECTION, REV1, classBody, classRoutes, summaryBody } from '../test/classFixtures'
import { SIGNED_IN, fakeApi, json, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, jobBody } from '../test/jobFixtures'
import { firstThen, never, open, pass, press, settle } from '../test/openApp'
import { HASH, LIST_ID, LIST_PATH, SPOTIFY_ID, SPOTIFY_STATUS_OK, listBody } from '../test/songFixtures'

// What a read that brings nothing must not do (#1649): take a known page away, leave a page stuck
// with nothing said, or make a change that worked look as if it had failed.

const NO_ANSWER = 'We stopped waiting for the server. It is safe to try again.'
const STALE = 'Your request went through, but the page could not be updated.'
beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const ACCOUNT = {
  'GET /api/auth/identities': { identities: [{ id: 'i1', provider: 'github', created_at: '2026-01-01T00:00:00Z' }], has_password: true, available: ['github'] },
  'GET /api/auth/mfa': { totp_enabled: true, recovery_codes_left: 10 },
  'GET /api/auth/sessions': [],
}

describe('a session read with no answer, once a session is known', () => {
  it('leaves the page: new recovery codes made after a confirm prompt are shown', async () => {
    const api = await open('/en/account#security', {
      ...ACCOUNT,
      // Only the read after the prompt hangs.
      'GET /api/auth/session': firstThen(SIGNED_IN, firstThen(never, SIGNED_IN)),
      'POST /api/auth/mfa/recovery-codes': firstThen(() => reason(403, 'reauth_required'), { recovery_codes: ['aaaa-1111'] }),
      'POST /api/auth/reauth': { status: 'ok' },
    })
    await press('New recovery codes')
    await press('Make new recovery codes') // the confirmation (#1688)
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Current password'), { target: { value: 'correct horse battery' } })
    await press('Make new recovery codes')
    await pass(ANSWER_TIMEOUT_MS + 1000)
    await settle()
    expect(screen.getByText('aaaa-1111')).toBeInTheDocument()
    expect(screen.queryByText('Cannot reach the server')).toBeNull()
    expect(api.to('POST', '/api/auth/mfa/recovery-codes')).toHaveLength(2)
  })

  it('still drops the page at once when the user signed out', async () => {
    await open('/en/account#security', {
      ...ACCOUNT,
      'GET /api/auth/session': firstThen(SIGNED_IN, never),
      'POST /api/auth/logout-all': new Response(null, { status: 204 }),
    })
    await press('Sign out everywhere')
    expect(window.location.pathname).toBe('/en/signin')
    expect(screen.queryByText('ann@example.test')).toBeNull()
  })

  it('says the session could not be read after a sign-in, with the retry', async () => {
    await open('/en/signin', {
      'GET /api/auth/session': firstThen({ authenticated: false, csrf_token: 'anon' }, never),
      'GET /api/auth/oauth/providers': { providers: [] },
      'POST /api/auth/login': { id: 'u1', email: 'ann@example.test', role: 'user' },
    })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ann@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse battery' } })
    await press('Sign in')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

  })
})

describe('a change that worked, then a read with no answer', () => {
  it.each([
    {
      name: 'unlinking a sign-in method',
      button: 'Unlink GitHub',
      routes: { 'GET /api/auth/identities': firstThen(ACCOUNT['GET /api/auth/identities'], never), 'DELETE /api/auth/identities/i1': new Response(null, { status: 204 }) },
    },
    {
      name: 'signing out a device',
      button: 'Sign out device',
      routes: {
        'GET /api/auth/sessions': firstThen([{ id: 's2', user_agent: 'Phone', created_at: '2026-10-01T10:00:00Z', last_seen_at: '2026-10-01T10:00:00Z', location_changed_at: null, current: false }], never),
        'DELETE /api/auth/sessions/s2': new Response(null, { status: 204 }),
      },
    },
    {
      name: 'withdrawing the player permission',
      button: 'Withdraw permission',
      tab: 'connections',
      routes: {
        'GET /api/auth/player-consent': firstThen({ enabled: true, consent_at: '2026-10-01T10:00:00Z' }, never),
        'DELETE /api/auth/player-consent': { withdrawn: true },
      },
    },
  ])('$name says the change went through', async ({ button, routes, tab }: { button: string; routes: object; tab?: string }) => {
    await open(`/en/account#${tab ?? 'security'}`, { ...ACCOUNT, ...routes })
    await press(button)
    // Unlinking asks first (#1688).
    if (button.startsWith('Unlink')) fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: button }))
    await settle()
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(STALE)).toBeInTheDocument()
    expect(screen.queryByText(NO_ANSWER)).toBeNull()
  })

  it('disconnecting MOWL says the change went through', async () => {
    await open('/en/account#connections', {
      ...ACCOUNT,
      'GET /api/connections': firstThen(
        { connections: [{ id: MOWL_CONNECTION, provider: 'mowl', status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }] },
        never,
      ),
      'DELETE /api/connections/mowl': new Response(null, { status: 204 }),
    })
    await press('Disconnect MOWL')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes, disconnect MOWL' }))
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.getByText(STALE)).toBeInTheDocument()
    expect(screen.queryByText(NO_ANSWER)).toBeNull()

  })
})

describe('a connection that could not be read', () => {
  const failed = () => reason(500, 'internal')

  it('names no product the user may not be offered', async () => {
    await open('/en/account#connections', {
      ...ACCOUNT,
      'GET /api/connections/spotify': failed,
      'GET /api/connections/player': failed,
    })
    expect(screen.getAllByTestId('connection-unread')).toHaveLength(2)
    expect(document.getElementById('main-content')).not.toHaveTextContent(/classbeat-player/)
  })

  it('names one the list holds', async () => {
    await open('/en/account#connections', {
      ...ACCOUNT,
      'GET /api/connections': { connections: [{ id: SPOTIFY_ID, provider: 'spotify', status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }] },
      'GET /api/connections/spotify': failed,
    })
    expect(within(screen.getByTestId('connection-unread')).getByRole('heading')).toHaveTextContent('Spotify')
  })
})

const RUNNING = { id: JOB_ID, kind: 'design_with_songs', state: 'waiting_for_approval' }
const WAITING = {
  songs: { state: 'waiting', job_id: JOB_ID, revision_id: LIST_ID, content_hash: HASH, expires_at: null },
  open_job_id: JOB_ID,
  open_job: RUNNING,
}

function composer(extra: Record<string, unknown> = {}) {
  return {
    ...classRoutes({ revisions: [summaryBody(REV1, 1, { origin: 'sketch' })] }),
    'GET /api/connections': { connections: [], composer_flow: true },
    [`GET ${CLASS_PATH}`]: classBody({ sport: 'cycling', composer: true }),
    [`GET ${CLASS_PATH}/interpretation`]: { interpret_job_id: JOB_ID, items: [] },
    [`GET ${CLASS_PATH}/pending-messages`]: { messages: [] },
    [`POST ${CLASS_PATH}/fill-songs`]: { job_id: JOB_ID },
    ...extra,
  }
}

describe('reads the composer waits for', () => {
  it('a waiting song list with no answer is said, with a retry that brings Approve', async () => {
    const api = await open(`/en/classes/${CLASS_ID}`, {
      ...composer({
        [`GET ${CLASS_PATH}`]: classBody({ sport: 'cycling', composer: true, fill_songs: { sketch_revision_id: REV1, attempt: 1, failure: null }, ...WAITING }),
      }),
      [`GET ${LIST_PATH}`]: firstThen(never, () => json(listBody())),
    })
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    expect(screen.queryByText('Wait for the running task to finish first.')).toBeNull()
    await press('Try again')
    expect(api.to('GET', LIST_PATH)).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Approve and save' })).toBeInTheDocument()

  })

  it.each([
    { after: 'an approval', go: async () => { await press('Approve and save'); await pass(600); fireEvent.click(screen.getByTestId('approve-now')); await settle() } },
    { after: 'a swap', go: () => press(/^Swap Hills/) },
  ])('the class with no answer after $after is said beside the button it holds, with a retry that brings the new state', async ({ go }) => {
    const cls = (extra: object) => classBody({ sport: 'cycling', composer: true, fill_songs: { sketch_revision_id: REV1, attempt: 1, failure: null }, ...extra })
    const next = cls({ ...WAITING, songs: { ...WAITING.songs, state: 'approved' }, open_job: { ...RUNNING, state: 'running' } })
    let reads = 0
    const api = await open(`/en/classes/${CLASS_ID}`, {
      ...composer({ [`GET ${CLASS_PATH}`]: (body: unknown, headers: Headers) => (++reads === 1 ? cls(WAITING) : reads === 2 ? never(body, headers) : next) }),
      [`GET ${LIST_PATH}`]: listBody(),
      [`POST /api/jobs/${JOB_ID}/approve`]: jobBody('running', { kind: 'design_with_songs' }),
      [`POST ${CLASS_PATH}/swap-songs`]: { job_id: JOB_ID },
      [`GET /api/jobs/${JOB_ID}`]: jobBody('running', { kind: 'design_with_songs' }),
      [`GET /api/jobs/${JOB_ID}/events`]: () => reason(500, 'internal'),
    })
    await go()
    expect(screen.getByRole('button', { name: 'Approve and save' })).toBeDisabled()
    await pass(ANSWER_TIMEOUT_MS)
    const step = screen.getByTestId('class-step')
    expect(within(step).getByRole('alert')).toHaveTextContent(STALE)
    expect(screen.getAllByTestId('read-failed')).toHaveLength(1)
    await press('Try again')
    expect(screen.queryByTestId('class-step')).toBeNull()
    expect(screen.queryByTestId('read-failed')).toBeNull()
    expect(api.to('GET', CLASS_PATH)).toHaveLength(3)
  })

  it('stored messages that could not be read are said before anything waits for approval', async () => {
    const api = await open(`/en/classes/${CLASS_ID}`, composer({ [`GET ${CLASS_PATH}/pending-messages`]: () => reason(500, 'internal') }))
    const before = api.to('GET', `${CLASS_PATH}/pending-messages`).length
    expect(screen.getByTestId('read-failed')).toBeInTheDocument()
    await press('Try again')
    expect(api.to('GET', `${CLASS_PATH}/pending-messages`)).toHaveLength(before + 1)
  })
})

describe('other reads of a class page', () => {
  it('a queued change that could not be read is said, and read again on request', async () => {
    const api = await open(`/en/classes/${CLASS_ID}`, {
      ...classRoutes(),
      'GET /api/connections': { connections: [], composer_flow: true },
      [`GET ${CLASS_PATH}/pending-messages`]: () => reason(500, 'internal'),
    })
    expect(screen.getByTestId('read-failed')).toBeInTheDocument()
    await press('Try again')
    expect(api.to('GET', `${CLASS_PATH}/pending-messages`)).toHaveLength(2)
  })

  it('the job of the latest request with no answer is not reported as unfinished', async () => {
    await open(`/en/classes/${CLASS_ID}`, {
      ...classRoutes({
        messages: [{ seq: 1, role: 'user', body: 'Longer climb', job_id: JOB_ID, base_revision_id: REV1, result_revision_id: null, change: null, created_at: '2026-10-29T10:30:00Z' }],
      }),
      [`GET /api/jobs/${JOB_ID}`]: never,
    })
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    expect(screen.queryByText('This request did not finish. Nothing changed.')).toBeNull()
  })

  it('an approved list whose job cannot be read offers the read again', async () => {
    const api = await open(`/en/classes/${CLASS_ID}`, {
      ...classRoutes({ cls: { studio: true, songs: { state: 'approved', job_id: JOB_ID, revision_id: LIST_ID, content_hash: HASH, expires_at: null } } }),
      [`GET ${CLASS_PATH}/timeline`]: () => reason(409, 'no_studio_draft'),
      [`GET ${LIST_PATH}`]: listBody({ status: 'approved' }),
      [`GET /api/jobs/${JOB_ID}`]: firstThen(() => reason(500, 'internal'), jobBody('completed', { kind: 'studio_songs' })),
    })
    expect(screen.getByTestId('read-failed')).toBeInTheDocument()
    await press('Try again')
    expect(api.to('GET', `/api/jobs/${JOB_ID}`)).toHaveLength(2)
    expect(screen.queryByTestId('read-failed')).toBeNull()

  })
})

describe('the deadline for a read that asks a provider', () => {
  it('is a little over the proxy limit of 60 s', () => {
    expect(PROVIDER_READ_TIMEOUT_MS).toBeGreaterThan(60_000)
    expect(PROVIDER_READ_TIMEOUT_MS).toBeLessThanOrEqual(65_000)
  })
})

describe('the fake API', () => {
  it.each(['/api/auth/sessions', '/api/auth/oauth/providers'])('has no default for %s, so a missing mock shows', async (path) => {
    fakeApi({})
    await expect(fetch(path)).rejects.toThrow('unexpected request')
  })
})

describe('the sources of the new-class page', () => {
  it('offers to read Spotify again when its status could not be read', async () => {
    const api = await open('/en/classes/new', {
      'GET /api/connections': { connections: [{ id: MOWL_CONNECTION, provider: 'mowl', status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }] },
      'GET /api/music/mowl-playlists': { playlists: [] },
      'GET /api/connections/spotify': firstThen(() => reason(500, 'internal'), SPOTIFY_STATUS_OK),
    })
    expect(screen.getByTestId('read-failed')).toBeInTheDocument()
    await press('Try again')
    expect(api.to('GET', '/api/connections/spotify')).toHaveLength(2)
    expect(screen.queryByTestId('read-failed')).toBeNull()
  })
})

/** Signed in until the change is sent; every session read after it never answers. */
function hanging(change: string, answer: object, extra: Record<string, unknown> = {}) {
  let changed = false
  return {
    'GET /api/auth/session': (() => (changed ? new Promise(() => undefined) : { ...SIGNED_IN, ...extra })) as Handler,
    [change]: (() => {
      changed = true
      return answer
    }) as Handler,
  }
}

function signedOutShown() {
  expect(screen.queryByRole('link', { name: 'My classes' })).toBeNull()
  expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0)
}

/** The link may be another account's than the one signed in here: only the session read can tell, and it did not answer. */
async function notKnownWho() {
  await pass(ANSWER_TIMEOUT_MS)
  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent(NO_ANSWER)
  expect(within(alert.closest('[data-testid="read-failed"]') as HTMLElement).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  expect(within(screen.getByRole('banner')).queryByRole('link', { name: 'Sign in' })).toBeNull()
}

describe('a change the server refuses because the session is over', () => {
  const over: Handler = () => reason(401, 'not_authenticated')

  it('"Sign out everywhere" leaves nothing of the account on screen, and does not say it worked', async () => {
    await open('/en/account#security', { ...ACCOUNT, 'POST /api/auth/logout-all': over, 'GET /api/auth/session': firstThen(SIGNED_IN, never) })
    await press('Sign out everywhere')
    expect(screen.queryByText('ann@example.test')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign out everywhere' })).toBeNull()
    expect(window.location.pathname).toBe('/en/account') // asks for a sign-in, and comes back here
    signedOutShown()
  })

  it('deleting the account does the same', async () => {
    await open('/en/account#data', { ...ACCOUNT, 'POST /api/account/delete': over, 'GET /api/auth/session': firstThen(SIGNED_IN, never) })
    await press('Delete my account')
    fireEvent.change(screen.getByLabelText('Your email'), { target: { value: 'ann@example.test' } })
    await press('Delete for good')
    expect(screen.queryByText('ann@example.test')).toBeNull()
    expect(window.location.pathname).toBe('/en/account')
    signedOutShown()
  })
})

describe('a change that ends the session, with the session read hanging', () => {
  it('a password reset shows the signed-out page at once', async () => {
    await open('/en/reset#token=reset-token', {
      ...hanging('POST /api/auth/password/reset/complete', { status: 'ok' }),
      'POST /api/auth/password/reset/info': { methods: [], passkeys: [] },
    })
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'correct horse battery' } })
    await press('Change password')
    signedOutShown()
    await notKnownWho()
  })

  it('undoing an email change shows the signed-out page at once', async () => {
    await open('/en/email-revert#token=revert-token', {
      ...hanging('POST /api/auth/email/revert', { status: 'ok' }),
    })
    await press('Undo the change')
    signedOutShown()
    await notKnownWho()
  })

  it('deleting the account leaves the account page at once', async () => {
    await open('/en/account#data', {
      ...ACCOUNT,
      ...hanging('POST /api/account/delete', new Response(null, { status: 204 })),
    })
    await press('Delete my account')
    fireEvent.change(screen.getByLabelText('Your email'), { target: { value: 'ann@example.test' } })
    await press('Delete for good')
    expect(window.location.pathname).toBe('/en')
    signedOutShown()
  })

  it('signing out from the header leaves the page at once', async () => {
    await open('/en/account#security', {
      ...ACCOUNT,
      ...hanging('POST /api/auth/logout', new Response(null, { status: 204 })),
    })
    fireEvent.pointerDown(screen.getByRole('button', { name: 'ann@example.test' }), { button: 0 })
    await settle()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    await settle()
    expect(window.location.pathname).toBe('/en/signin')
  })
})

describe('a saved language whose session read hangs', () => {
  it('stays chosen', async () => {
    await open('/en/account#appearance', {
      ...ACCOUNT,
      ...hanging('PUT /api/account/locale', { locale: 'en' }, { locales: ['en', 'sv'] }),
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'en' } })
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('en')
  })
})

describe('the player dialog after a disconnect whose read hangs', () => {
  it('says the change went through', async () => {
    await open('/en/account/player', {
      ...ACCOUNT,
      'GET /api/connections/player': firstThen(
        { status: 'connected', last_error: null, connected_at: '2026-11-10T10:00:00Z', link_enabled: true },
        firstThen(never, { status: 'not_connected', last_error: null, connected_at: null, link_enabled: true }),
      ),
      'GET /api/external-operations': { operations: [] },
      'DELETE /api/connections/player': { disconnected: true, link_may_remain: false },
    })
    await press('Disconnect classbeat-player')
    fireEvent.click(screen.getByRole('button', { name: 'Yes, disconnect' }))
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.getByText(STALE)).toBeInTheDocument()
    expect(screen.queryByText(NO_ANSWER)).toBeNull()
  })
})

describe('the linked-connections tile of the account page', () => {
  it('is left out, not counted as not linked, when Spotify could not be read', async () => {
    await open('/en/account#security', { ...ACCOUNT, 'GET /api/connections/spotify': () => reason(500, 'internal') })
    expect(screen.queryByTestId('account-stat-linked')?.textContent ?? '').not.toContain('of 2 linked')
  })
})
