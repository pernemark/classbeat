import { act, cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../api/classes'
import { decodeReadingExtras } from '../api/readingExtras'
import { ANSWER_TIMEOUT_MS, PROVIDER_READ_TIMEOUT_MS } from '../api/deadline'
import { ReadingQuestions } from '../components/classes/ReadingQuestions'
import { SteerPanel } from '../components/classes/SteerPanel'
import { StudioSpotifySync } from '../components/studio/StudioSpotifySync'
import { SwedebeatSection } from '../components/swedebeat/SwedebeatSection'
import { en } from '../i18n/en'
import { CLASS_PATH, CONTENT, MOWL_CONNECTION, REV1, classBody, classRoutes, message, revisionBody, summaryBody } from '../test/classFixtures'
import { SIGNED_IN, fakeApi, json, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, jobBody } from '../test/jobFixtures'
import { firstThen, mount, never, open, pass, press, settle } from '../test/openApp'
import { HASH, LIST_ID, SPOTIFY_ID, SPOTIFY_STATUS_OK, listBody } from '../test/songFixtures'

// A read whose answer decides what is offered (#1649): not knowing is never "off", "none" or "not linked".
// Each is made to fail, to bring no answer, and to answer late, both just before the deadline and after it.

const NO_ANSWER = en['error.noAnswer']
const NEUTRAL = en['read.failed']
const PENDING = `${CLASS_PATH}/pending-messages`
const MSG = 'd1111111-1111-4111-8111-111111111111'
const queued = { message_id: MSG, body: 'Longer warm-up', status: 'pending', reason: null, job_id: null, created_at: '2026-11-28T10:00:00Z' }
const OK = { status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }
const FLAG_ON = { connections: [], composer_flow: true }
const APPROVED = { state: 'approved', job_id: null, revision_id: LIST_ID, content_hash: HASH, expires_at: null }

type Routes = Record<string, Handler | object>
type Api = ReturnType<typeof fakeApi>

interface Case {
  name: string
  /** The read that is made to bring nothing. */
  read: string
  /** Its real answer. */
  answer: object
  /** Calls answered as usual before that (the read is made for more than one thing). */
  first?: number
  /** What the page says when it failed. */
  says: string
  show: (routes: Routes) => Promise<Api>
  /** While nothing is known: nothing is claimed. */
  unknown: (api: Api) => void
  /** Once it is read. */
  known: (api: Api) => void
}

const absent = (text: string) => { expect(screen.queryByText(text)).toBeNull() }

const composerRoutes: Routes = {
  ...classRoutes({ revisions: [summaryBody(REV1, 1, { origin: 'sketch' })], messages: [message(1, 'user', 'Three climbs', { job_id: JOB_ID, base_revision_id: null })] }),
  'GET /api/connections': {
    connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }, { id: SPOTIFY_ID, provider: 'spotify', ...OK }],
    composer_flow: true,
  },
  'GET /api/connections/spotify': SPOTIFY_STATUS_OK,
  'GET /api/music/mowl-playlists': { playlists: [] },
  [`GET ${CLASS_PATH}`]: classBody({ sport: 'cycling', composer: true, music_decision: { state: 'decided', choice: 'pick', playlists: 0 } }),
  [`GET ${CLASS_PATH}/revisions/${REV1}`]: revisionBody(REV1, 1, CONTENT, { origin: 'sketch', provenance: { origin: 'sketch' } }),
  [`GET ${CLASS_PATH}/interpretation`]: { interpret_job_id: JOB_ID, items: [] },
  [`GET ${PENDING}`]: { messages: [] },
  [`POST ${CLASS_PATH}/fill-songs`]: { job_id: JOB_ID },
}

const CASES: Case[] = [
  {
    name: 'the composer flag, with a queued change waiting',
    read: 'GET /api/connections',
    answer: FLAG_ON,
    says: en['cw.approve.checkFailed'],
    show: (routes) =>
      open(`/en/classes/${CLASS_ID}`, { ...classRoutes(), [`GET ${PENDING}`]: { messages: [queued] }, [`POST ${PENDING}/${MSG}/submit`]: { ...queued, status: 'submitted' }, ...routes }),
    unknown: (api) => { expect(api.calls.filter((c) => c.path.startsWith(PENDING))).toHaveLength(0) },
    known: (api) => { expect(api.to('POST', `${PENDING}/${MSG}/submit`)).toHaveLength(1) },
  },
  {
    name: 'the composer flag, on "Steer the design"',
    read: 'GET /api/connections',
    answer: FLAG_ON,
    says: NEUTRAL,
    show: (routes) => mount(<SteerPanel classId={CLASS_ID} version={0} />, { [`GET ${PENDING}`]: { messages: [] }, ...routes }),
    unknown: (api) => {
      expect(screen.queryByTestId('steer-panel')).toBeNull()
      expect(api.to('GET', PENDING)).toHaveLength(0)
    },
    known: () => { expect(screen.getByTestId('steer-panel')).toBeInTheDocument() },
  },
  {
    name: 'the queued changes, on "Steer the design"',
    read: `GET ${PENDING}`,
    answer: { messages: [queued] },
    says: en['cw.approve.checkFailed'],
    show: (routes) => mount(<SteerPanel classId={CLASS_ID} version={0} />, { 'GET /api/connections': FLAG_ON, ...routes }),
    unknown: () => { expect(screen.getByLabelText('Your change')).toBeEnabled() },
    known: () => { expect(screen.getByText('Longer warm-up', { selector: 'p, span' })).toBeInTheDocument() },
  },
  {
    name: 'the composer flag, for the answers to the music question',
    read: 'GET /api/connections',
    answer: FLAG_ON,
    says: en['interp.confirm.optionUnread'],
    show: (routes) =>
      mount(
        <ReadingQuestions
          questions={decodeReadingExtras({ questions: [{ topic: 'music', code: 'which_music', options: ['my_playlists', 'no_music'], no_music_index: 1 }] }).questions}
          confirm={{ interpretJobId: JOB_ID, onDesign: vi.fn(), onReread: vi.fn(() => Promise.resolve(null)), rereadFailed: false }}
        />,
        { 'GET /api/music/mowl-playlists': { playlists: [] }, ...routes },
      ),
    unknown: () => {
      expect(screen.queryByRole('radio', { name: 'Use one of my playlists' })).toBeNull()
      expect(screen.getByRole('radio', { name: 'No music' })).toBeEnabled()
    },
    known: () => { expect(screen.getByRole('radio', { name: 'Use one of my playlists' })).toBeInTheDocument() },
  },
  {
    name: 'the consent status, before the song search',
    read: 'GET /api/connections/spotify',
    answer: { ...SPOTIFY_STATUS_OK, pool_consent: false, consent_text: 'The working playlist sentence.' },
    first: 1,
    says: NEUTRAL,
    show: (routes) => open(`/en/classes/${CLASS_ID}`, { ...composerRoutes, ...routes }),
    unknown: (api) => {
      expect(screen.queryByTestId('music-consent')).toBeNull()
      expect(api.to('POST', `${CLASS_PATH}/fill-songs`)).toHaveLength(0)
    },
    known: () => { expect(screen.getByTestId('music-consent')).toHaveTextContent('The working playlist sentence.') },
  },
  {
    name: 'the stored reading of the composer',
    read: `GET ${CLASS_PATH}/interpretation`,
    answer: { interpret_job_id: JOB_ID, items: [], pinned_songs: [{ title: 'Africa', artist: 'Toto' }] },
    says: en['cw.readingFailed'],
    show: (routes) => open(`/en/classes/${CLASS_ID}`, { ...composerRoutes, ...routes }),
    unknown: () => { expect(screen.queryByTestId('reading-card')).toBeNull() },
    known: () => { expect(screen.getByTestId('reading-card')).toHaveTextContent('Africa') },
  },
  {
    name: 'whether the user uses Swedebeat',
    read: 'GET /api/connections',
    answer: { connections: [], swedebeat: { enabled: true, available: true, uses_swedebeat: true } },
    says: NEUTRAL,
    show: (routes) =>
      mount(<SwedebeatSection summary={{ id: CLASS_ID, swedebeatOn: true, soundless: false, songs: { ...APPROVED, jobId: null, revisionId: LIST_ID }, swedebeatMatch: null, openJob: null } as unknown as ClassSummary} onReload={vi.fn()} />, routes),
    unknown: () => { absent(en['swed.title']) },
    known: () => { expect(screen.getByRole('button', { name: en['swstart.match'] })).toBeInTheDocument() },
  },
  {
    name: 'the sync of a studio list to Spotify',
    read: `GET ${CLASS_PATH}/spotify-sync/${REV1}`,
    answer: { working_copy: { state: 'failed', detail: null }, final: null },
    says: NEUTRAL,
    show: (routes) => mount(<StudioSpotifySync classId={CLASS_ID} revisionId={REV1} target="working_copy" />, routes),
    unknown: () => { expect(screen.queryByRole('button', { name: en['studio.sync.again'] })).toBeNull() },
    known: () => { expect(screen.getByRole('button', { name: en['studio.sync.again'] })).toBeInTheDocument() },
  },
  ...(['GET /api/connections/spotify', 'GET /api/connections'] as const).map(
    (read): Case => ({
      name: `${read} on the Music page`,
      read,
      answer: read === 'GET /api/connections' ? { connections: [] } : { ...SPOTIFY_STATUS_OK, status: 'not_connected' },
      says: NEUTRAL,
      show: (routes) =>
        open('/en/music', { 'GET /api/music/class-playlists': { playlists: [] }, 'GET /api/connections/spotify': SPOTIFY_STATUS_OK, ...routes }),
      unknown: () => {
        expect(screen.queryByRole('region', { name: en['music.page.connectTitle'] })).toBeNull()
        expect(document.body).not.toHaveTextContent(/could not[^.]*Spotify/i)
      },
      known: () => { expect(screen.getByRole('region', { name: en['music.page.connectTitle'] })).toBeInTheDocument() },
    }),
  ),
  {
    name: 'whether an invite can be requested',
    read: 'GET /api/settings/public',
    answer: { banner: null, signup_mode: 'invite', support_address: null },
    says: en['signup.modeFailed'],
    show: (routes) =>
      open('/en/signup?request=invite', { 'GET /api/auth/session': { authenticated: false, csrf_token: 'anon' }, 'GET /api/auth/oauth/providers': { providers: [] }, ...routes }),
    unknown: () => {
      expect(screen.queryByLabelText(en['inviteRequest.heardFrom'])).toBeNull()
      expect(screen.queryByLabelText('Password')).toBeNull()
    },
    known: () => { expect(screen.getByLabelText(en['inviteRequest.heardFrom'])).toBeInTheDocument() },
  },
  {
    name: 'the connection the approved class is saved with',
    read: 'GET /api/connections',
    answer: composerRoutes['GET /api/connections']!,
    first: 1, // the composer flag
    says: en['error.server'],
    show: (routes) =>
      open(`/en/classes/${CLASS_ID}`, {
        ...composerRoutes,
        ...classRoutes({ revisions: [summaryBody(REV1, 1, { origin: 'design_with_songs' })] }),
        [`GET ${CLASS_PATH}`]: classBody({ sport: 'cycling', composer: true, save_pending: { revision_id: REV1, content_hash: HASH, job_id: JOB_ID } }),
        [`GET ${CLASS_PATH}/revisions/${REV1}`]: revisionBody(REV1, 1, CONTENT, { origin: 'design_with_songs' }),
        'POST /api/jobs': () => json(jobBody('queued', { kind: 'save_workout' }), 201),
        ...routes,
      }),
    unknown: (api) => { expect(api.to('POST', '/api/jobs')).toHaveLength(0) },
    known: (api) => { expect(api.to('POST', '/api/jobs')).toHaveLength(1) },
  },
]

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const LONGEST = Math.max(ANSWER_TIMEOUT_MS, PROVIDER_READ_TIMEOUT_MS)

describe.each(CASES)('$name', ({ read, answer, first = 0, says, show, unknown, known }) => {
  /** The answer once `ready` is set; until then `meanwhile` answers. Calls before the `first`-th are answered. */
  function route(meanwhile: Handler) {
    let calls = 0
    const state = { ready: false }
    const handler: Handler = (body, headers) => (calls++ < first || state.ready ? json(answer) : meanwhile(body, headers))
    return { state, routes: { [read]: handler } }
  }

  it.each([
    { what: 'fails', meanwhile: (() => reason(500, 'internal')), text: says },
    { what: 'brings no answer', meanwhile: never, text: NO_ANSWER },
  ])('when it $what: says so, claims nothing, and is read again on request', async ({ meanwhile, text }) => {
    const { state, routes } = route(meanwhile)
    const api = await show(routes)
    if (meanwhile === never) {
      expect(screen.queryByTestId('read-failed')).toBeNull()
      unknown(api)
      await pass(LONGEST)
    }
    const box = screen.getByTestId('read-failed')
    expect(within(box).getByRole('alert')).toHaveTextContent(text)
    unknown(api)
    state.ready = true
    await press('Try again')
    await settle()
    expect(screen.queryByTestId('read-failed')).toBeNull()
    known(api)
  })

  it('when it answers late: claims nothing meanwhile, then shows it', async () => {
    const late: Handler = () => new Promise((resolve) => { setTimeout(() => { resolve(json(answer)) }, ANSWER_TIMEOUT_MS - 5000) })
    const api = await show(route(late).routes)
    await pass(ANSWER_TIMEOUT_MS - 10_000)
    unknown(api)
    expect(screen.queryByTestId('read-failed')).toBeNull()
    await pass(10_000)
    await settle()
    known(api)
    expect(screen.queryByTestId('read-failed')).toBeNull()
  })

  it('when it answers after the deadline: the retry stays, and its answer counts', async () => {
    const late: Handler = () => new Promise((resolve) => { setTimeout(() => { resolve(json(answer)) }, LONGEST + 5000) })
    const { state, routes } = route(late)
    const api = await show(routes)
    await pass(LONGEST + 10_000)
    expect(screen.getByTestId('read-failed')).toHaveTextContent(NO_ANSWER)
    unknown(api)
    state.ready = true
    await press('Try again')
    await settle()
    known(api)
  })
})

describe('a change in an ordinary class, while it is not known whether it is a studio class', () => {
  const routes = (timeline: Handler): Routes => ({
    ...classRoutes({ cls: { studio: true, songs: APPROVED } }),
    [`GET ${CLASS_PATH}/timeline`]: timeline,
    [`GET ${CLASS_PATH}/outputs`]: { enabled_outputs: [], outputs: [] },
    [`GET ${CLASS_PATH}/revisions/${LIST_ID}`]: listBody({ status: 'approved' }),
  })

  it('waits and says where the retry is, then can be sent', async () => {
    await open(`/en/classes/${CLASS_ID}`, routes(firstThen(() => reason(500, 'internal'), () => reason(409, 'no_studio_draft'))))
    expect(screen.getByText(en['class.chat.kindUnread'])).toBeInTheDocument()
    await press('Try again')
    absent(en['class.chat.kindUnread'])
    expect(screen.getByLabelText(en['class.chat.label'])).toBeEnabled()
  })

  it('waits while the answer is late, and says so at the deadline', async () => {
    await open(`/en/classes/${CLASS_ID}`, routes(never))
    absent(en['class.chat.kindUnread'])
    expect(screen.queryByLabelText(en['class.chat.label'])?.matches(':enabled') ?? false).toBe(false)
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(en['class.chat.kindUnread'])).toBeInTheDocument()
  })
})

describe('the linked-connections tile, with Spotify not read', () => {
  it.each([
    { what: 'no answer', answer: never },
    { what: 'a failed read', answer: (() => reason(500, 'internal')) },
  ])('$what: the tile claims no count', async ({ answer }) => {
    await open('/en/account#connections', {
      'GET /api/auth/session': SIGNED_IN,
      'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
      'GET /api/auth/mfa': { totp_enabled: false, recovery_codes_left: 0 },
      'GET /api/auth/sessions': [],
      'GET /api/connections': { connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }, { id: SPOTIFY_ID, provider: 'spotify', ...OK }] },
      'GET /api/connections/spotify': answer,
    })
    expect(screen.queryByTestId('account-stat-linked')).toBeNull()
    await pass(PROVIDER_READ_TIMEOUT_MS)
    expect(screen.queryByTestId('account-stat-linked')).toBeNull()
    expect(document.body).not.toHaveTextContent('of 2 linked')
  })
})

describe('a class page whose job has ended, with the read after it bringing nothing', () => {
  const RUNNING = { open_job_id: JOB_ID, open_job: { id: JOB_ID, kind: 'design_with_songs', state: 'running' } }
  const composer = (cls: Handler, job: Handler): Routes => ({ ...composerRoutes, [`GET ${CLASS_PATH}`]: cls, [`GET /api/jobs/${JOB_ID}`]: job, [`GET /api/jobs/${JOB_ID}/events`]: () => reason(500, 'internal') })
  const before = classBody({ sport: 'cycling', composer: true, ...RUNNING })
  const after = classBody({ sport: 'cycling', composer: true })

  it.each([
    { what: 'fails', meanwhile: (() => reason(500, 'internal')), text: en['class.page.newestFailed'] },
    { what: 'gets no answer', meanwhile: never, text: NO_ANSWER },
  ])('when it $what: keeps the page, says it may be old, and reads again', async ({ meanwhile, text }) => {
    const cls = firstThen(before, firstThen(meanwhile, after))
    await open(`/en/classes/${CLASS_ID}`, composer(cls, () => jobBody('completed', { kind: 'design_with_songs' })))
    if (meanwhile === never) {
      absent(NO_ANSWER)
      await pass(ANSWER_TIMEOUT_MS)
    }
    expect(within(screen.getByTestId('read-failed')).getByRole('alert')).toHaveTextContent(text)
    expect(screen.getByTestId('job-status')).toBeInTheDocument() // the class as it was
    await press('Try again')
    expect(screen.queryByTestId('read-failed')).toBeNull()
    expect(screen.queryByTestId('job-status')).toBeNull()
  })

  it.each([
    { status: 404, why: 'not_found' },
    { status: 401, why: 'not_authenticated' },
  ])('a job that answers $status is over: the class is read again, once', async ({ status, why }) => {
    const api = await open(`/en/classes/${CLASS_ID}`, composer(() => before, () => reason(status, why)))
    await pass(20_000)
    expect(api.to('GET', CLASS_PATH)).toHaveLength(2)
  })

  it('a first design that is gone says so and reads the class again, once', async () => {
    const api = await open(`/en/classes/${CLASS_ID}`, {
      ...classRoutes({ cls: { current_revision_id: null, current_revision_number: null, open_job_id: JOB_ID, open_job: { id: JOB_ID, kind: 'design_draft', state: 'running' } }, revisions: [] }),
      [`GET /api/jobs/${JOB_ID}`]: () => reason(404, 'not_found'),
    })
    await pass(20_000)
    expect(screen.getByText(en['job.notFound.text'])).toBeInTheDocument()
    expect(api.to('GET', CLASS_PATH)).toHaveLength(2)
  })
})

describe('Spotify connected in another tab, with the consent status not read on coming back', () => {
  it.each([
    { what: 'fails', meanwhile: (() => reason(500, 'internal')), text: NEUTRAL },
    { what: 'brings no answer', meanwhile: never, text: NO_ANSWER },
  ])('when it $what: says so in the place of the consent card, with the retry', async ({ meanwhile, text }) => {
    let linked = false
    const both = composerRoutes['GET /api/connections'] as { connections: object[] }
    const consent = { ...SPOTIFY_STATUS_OK, pool_consent: false, consent_text: 'The working playlist sentence.' }
    const linkedReads = firstThen(consent, firstThen(meanwhile, consent))
    await open(`/en/classes/${CLASS_ID}`, {
      ...composerRoutes,
      'GET /api/connections': () => (linked ? both : { ...both, connections: both.connections.slice(0, 1) }),
      // The first read says that the consent is missing; the card's own read is the second.
      'GET /api/connections/spotify': (body, headers) => (linked ? linkedReads(body, headers) : consent),
    })
    expect(screen.getByTestId('music-connect')).toBeInTheDocument()
    linked = true
    act(() => { window.dispatchEvent(new Event('focus')) })
    await settle()
    if (meanwhile === never) {
      expect(screen.getByTestId('music-consent-loading')).toBeInTheDocument()
      await pass(LONGEST)
    }
    expect(within(screen.getByTestId('read-failed')).getByRole('alert')).toHaveTextContent(text)
    expect(screen.queryByTestId('music-consent-loading')).toBeNull()
    await press('Try again')
    expect(screen.getByTestId('music-consent')).toHaveTextContent('The working playlist sentence.')
  })
})
