import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { timing } from '../components/swedebeat/useNextStep'
import { classBody, classRoutes, REV1 } from '../test/classFixtures'
import { goTo, heldSession } from '../test/adminLeaving'
import { SIGNED_IN, json, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, PLAYLIST_ID, jobBody, openStream } from '../test/jobFixtures'
import { DRAFT_MIX, OTHER_DIGEST, PREVIEW_PATH, previewBody } from '../test/mixFixtures'
import { firstThen, never, open, pass, press, settle } from '../test/openApp'
import {
  BRIEF,
  CLASS_PATH,
  HASH,
  LIST_ID,
  LIST_PATH,
  MOWL_ID,
  NEW_JOB,
  SPOTIFY_ID,
  SPOTIFY_STATUS_OK,
  connectionsBody,
  listBody,
  waitingJob,
} from '../test/songFixtures'

// Every button that starts a job (#1652): with no answer it says what may have happened, keeps what the user
// typed, and the next press sends the same request with the same key, which the server answers with the job
// the first one made (`jobs/user.py create`). What the key does in detail is in `hooks/useStart.test.tsx`.

const JOB = `/api/jobs/${JOB_ID}`
const PAGE = `/en/classes/${CLASS_ID}`
const JOB_PAGE = `/en/jobs/${JOB_ID}`
const MATCH_ID = '77777777-7777-4777-8777-777777777777'
const SWEDE_ID = 'c0000000-0000-4000-8000-000000000003'
const HANDOFF = `${CLASS_PATH}/swedebeat-handoff`
const STUDIO_LIST = `${CLASS_PATH}/studio-songs/${LIST_ID}`
const SONGS = { state: 'approved', job_id: null, revision_id: LIST_ID, content_hash: HASH, expires_at: null }
const APPROVED_LIST = { [`GET ${LIST_PATH}`]: listBody({ status: 'approved' }) }

type Routes = Record<string, Handler | object>
interface Case {
  name: string
  url: string
  routes: Routes
  /** Where the start is sent. */
  to?: string
  /** What the user does first, and still sees after the lost answer. */
  fill?: () => void | Promise<void>
  kept?: () => void
  button: string
  /** What the notice says besides the button to press. */
  says?: RegExp
  /** It first stops the old list, and that is what waits for the session: left by then, nothing is started. */
  stopsFirst?: boolean
  lands: string
}

const type = (label: string | RegExp, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
const holds = (label: string | RegExp, value: string) => {
  expect(screen.getByLabelText(label)).toHaveValue(value)
}
const MOWL_PLAYLISTS = { 'GET /api/music/mowl-playlists': { playlists: [{ spotify_playlist_id: PLAYLIST_ID, name: 'Hills' }] } }
const songJob = (state: string, extra: Record<string, unknown> = {}) =>
  jobBody(state, { kind: 'design_with_songs', approval_revision_id: LIST_ID, ...extra })

const swedebeatConnections = {
  connections: [
    ...connectionsBody().connections,
    { id: SWEDE_ID, provider: 'swedebeat', status: 'connected', account: 'a@example.test', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null },
  ],
  swedebeat: { enabled: true, available: true, uses_swedebeat: true },
}
const MATCH = {
  id: MATCH_ID, number: 3, kind: 'swedebeat_match', parent_id: LIST_ID, content_hash: HASH, found: 0, unsure: 0, missing: 1, swedebeat_sec: 700,
  songs: [{ position: 1, status: 'missing', wanted: { title: 'Wanted', artist: 'Artist' }, swedebeat: null }],
}
const handoff = (extra: Record<string, unknown> = {}) => ({
  state: 'open', verdict: null, mix_id: null, candidates: [], missing_positions: [], analysed_sec: null, expected_low_sec: null,
  expected_high_sec: null, expires_at: '2026-11-09T10:00:00Z', checked_at: null, ...extra,
})
const swedebeat = (match: object | null, more: Routes = {}): Routes => ({
  ...classRoutes({ cls: { songs: SONGS, swedebeat_match: match } }),
  ...APPROVED_LIST,
  [`GET ${CLASS_PATH}/revisions/${MATCH_ID}`]: MATCH,
  'GET /api/connections': swedebeatConnections,
  [`GET ${HANDOFF}`]: () => reason(404, 'not_found'),
  ...more,
})

const studio = (preview: object): Routes => ({
  ...classRoutes({ cls: { studio: true } }),
  'GET /api/connections': swedebeatConnections,
  [`GET ${CLASS_PATH}/timeline`]: {
    revision_id: REV1, content_hash: HASH, ...DRAFT_MIX, duration_sec: 1320, workout_sec: 1200, tracks: [], crossfades: [], intervals: [],
  },
  [`GET ${CLASS_PATH}/spotify-sync/${REV1}`]: { working_copy: null, final: null },
  [`GET ${CLASS_PATH}/outputs`]: { enabled_outputs: ['spotify_playlist', 'swedebeat_playlist', 'swedebeat_mix', 'mowl'], outputs: [] },
  [`POST ${PREVIEW_PATH}`]: preview,
})
const studioList = {
  revision_id: LIST_ID, content_hash: HASH, target_sec: 600, total_sec: 580, rounds: 1, note: '', approvable: false,
  evidence: { state: 'suspected_unavailable', sent: 3, missing_first: 3, missing: 3, anyway: false }, songs: [],
}
const tickDjMix = async () => {
  fireEvent.click(screen.getByRole('checkbox', { name: /^DJ mix/ }))
  await pass(1000)
}
const djMixTicked = () => {
  expect(screen.getByRole('checkbox', { name: /^DJ mix/ })).toBeChecked()
}

const CASES: Case[] = [
  {
    name: 'a new class from the start screen',
    url: '/en/classes/new',
    routes: { 'GET /api/connections': connectionsBody(true), 'GET /api/connections/spotify': SPOTIFY_STATUS_OK, ...MOWL_PLAYLISTS },
    fill: () => { type('Describe your class', 'Three climbs') },
    kept: () => { holds('Describe your class', 'Three climbs') },
    button: 'Design my class',
    lands: PAGE,
  },
  {
    name: 'a new class from the composer',
    url: '/en/classes/new',
    routes: {
      'GET /api/connections': { ...connectionsBody(true), composer_flow: true },
      'GET /api/connections/spotify': SPOTIFY_STATUS_OK,
      ...MOWL_PLAYLISTS,
    },
    fill: () => { type('Describe your class', 'Three climbs') },
    kept: () => { holds('Describe your class', 'Three climbs') },
    button: 'Start',
    lands: PAGE,
  },
  {
    name: 'a new class from the advanced form',
    url: '/en/classes/new/advanced',
    routes: { 'GET /api/connections': connectionsBody(false), ...MOWL_PLAYLISTS },
    fill: () => {
      type('Class name', 'Tuesday climb')
      type('Anything else?', 'No standing')
      fireEvent.click(screen.getByRole('radio', { name: 'Hills' }))
    },
    kept: () => {
      holds('Class name', 'Tuesday climb')
      holds('Anything else?', 'No standing')
      expect(screen.getByRole('radio', { name: 'Hills' })).toBeChecked()
    },
    button: 'Design my class',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'the same design again',
    url: JOB_PAGE,
    routes: { [`GET ${JOB}`]: jobBody('failed', { error_category: 'model_error' }) },
    button: 'Try again',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'a new search for songs',
    url: JOB_PAGE,
    routes: {
      [`GET ${JOB}`]: waitingJob(),
      [`GET ${JOB}/events`]: openStream,
      [`GET ${LIST_PATH}`]: listBody(),
      [`POST ${JOB}/cancel`]: songJob('cancelled'),
      'GET /api/connections': connectionsBody(),
      [`GET ${CLASS_PATH}`]: classBody({ brief: BRIEF }),
    },
    fill: () => {
      fireEvent.click(screen.getByRole('button', { name: 'Replace Rolling <i>hills</i>' }))
      type(/What to change/, 'More rock')
    },
    kept: () => { holds(/What to change/, 'More rock') },
    button: 'Ask for changes',
    says: /These songs may already be stopped/,
    stopsFirst: true,
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'a search again from the remembered form',
    url: JOB_PAGE,
    routes: { [`GET ${JOB}`]: songJob('failed', { error_category: 'pool_too_small' }), 'GET /api/connections': connectionsBody() },
    button: 'Pick songs again',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'the playlist of approved songs once more',
    url: JOB_PAGE,
    routes: {
      [`GET ${JOB}`]: songJob('failed', { error_category: 'playlist_mismatch', approved_at: '2026-10-30T10:00:00Z' }),
      'GET /api/connections': connectionsBody(),
      [`GET ${CLASS_PATH}`]: classBody({ brief: BRIEF }),
      ...APPROVED_LIST,
    },
    button: 'Create playlist again',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'other songs for a class',
    url: PAGE,
    routes: { ...classRoutes({ cls: { songs: SONGS } }), ...APPROVED_LIST, 'GET /api/connections': connectionsBody() },
    fill: () => {
      fireEvent.click(screen.getByRole('button', { name: 'Replace Hills <b>bold</b>' }))
      type('What should be different?', 'Faster please')
    },
    kept: () => {
      holds('What should be different?', 'Faster please')
      expect(screen.getByRole('button', { name: 'Replace Hills <b>bold</b>' })).toHaveAttribute('aria-pressed', 'true')
    },
    button: 'Change marked songs',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'a change of the studio list',
    url: JOB_PAGE,
    routes: {
      [`GET ${JOB}`]: waitingJob({ kind: 'studio_songs' }),
      [`GET ${JOB}/events`]: openStream,
      [`GET ${STUDIO_LIST}`]: studioList,
      [`GET ${CLASS_PATH}/spotify-sync/${LIST_ID}`]: { working_copy: null, final: null },
    },
    to: `${STUDIO_LIST}/swap-anyway`,
    button: 'Swap anyway',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'the design of an approved studio list',
    url: PAGE,
    routes: {
      ...classRoutes({ cls: { songs: { ...SONGS, job_id: JOB_ID } } }),
      [`GET ${JOB}`]: jobBody('completed', { kind: 'studio_songs' }),
    },
    to: `${STUDIO_LIST}/design`,
    button: 'Start the design',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'the approval of outputs',
    url: PAGE,
    routes: studio(previewBody()),
    fill: tickDjMix,
    kept: djMixTicked,
    to: `${CLASS_PATH}/outputs`,
    button: 'Approve and create',
    says: /What you chose may already be on its way.*nothing is made twice/,
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'the choices of a mix',
    url: PAGE,
    routes: studio(previewBody({ spec_digest: OTHER_DIGEST })),
    fill: tickDjMix,
    kept: djMixTicked,
    button: 'Apply these choices',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'a new plan for the other songs',
    url: PAGE,
    routes: studio(previewBody({ spec_digest: null, windows: null, crossfades: null, total_sec: null, refusal: { reason: 'workout_does_not_fit' } })),
    fill: tickDjMix,
    kept: djMixTicked,
    button: 'Re-plan the other songs',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'the match with Swedebeat',
    url: PAGE,
    routes: swedebeat(null),
    button: 'Match with Swedebeat',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'other songs for those Swedebeat lacks',
    url: PAGE,
    routes: swedebeat({ revision_id: MATCH_ID, approved: false }),
    button: 'Replace songs',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
  {
    name: 'the design on a Swedebeat mix',
    url: PAGE,
    routes: swedebeat(
      { revision_id: MATCH_ID, approved: true },
      { [`GET ${HANDOFF}`]: handoff({ state: 'verified', verdict: 'ok', mix_id: 'mix-1', checked_at: '2026-11-02T10:00:00Z' }) },
    ),
    to: `${HANDOFF}/design`,
    button: 'Design the class',
    lands: `/en/jobs/${NEW_JOB.id}`,
  },
]

const alertsText = () => screen.getAllByRole('alert').map((a) => a.textContent).join(' ')
const exactly = (name: string) => new RegExp(`^${name}$`)

beforeEach(() => {
  vi.useFakeTimers()
  timing.pollMs = 1
  window.sessionStorage.clear()
  window.sessionStorage.setItem(
    `classbeat.design-input.${JOB_ID}`,
    JSON.stringify({ title: 'T', brief: BRIEF, music: { source: 'mowl_spotify_playlist', spotify_playlist_id: PLAYLIST_ID }, mowl_connection_id: MOWL_ID }),
  )
  window.sessionStorage.setItem(
    `classbeat.pick-input.${JOB_ID}`,
    JSON.stringify({ class_id: CLASS_ID, brief: BRIEF, mode: 'pick', mowl_connection_id: MOWL_ID, spotify_connection_id: SPOTIFY_ID }),
  )
})
afterEach(() => {
  vi.useRealTimers()
  window.sessionStorage.clear()
})

/** The page, filled in, and its button pressed. */
async function begin({ url, routes, to = '/api/jobs', fill, button }: Case, start: Handler, session = heldSession(SIGNED_IN), hold = false) {
  const api = await open(url, { ...routes, [`POST ${to}`]: start, 'GET /api/auth/session': session.route })
  await pass(1000)
  await fill?.()
  await settle()
  if (hold) session.hold()
  await press(exactly(button))
  return { sent: () => api.to('POST', to) }
}
const answer = (job: { id: string; state: string }, status: number): Handler => (body) => {
  const made = { ...job, job_id: job.id, revision_id: null, designed: false }
  const kind = (body as { kind?: string } | undefined)?.kind
  return json(kind === undefined ? made : { ...made, kind }, status)
}
const STARTED = answer(NEW_JOB, 201)
/** One job per key, and a key with something else is refused, as the server does it (`jobs/user.py create`). */
function keyed() {
  const jobs = new Map<string | null, string>()
  const start: Handler = (body, headers) => {
    const key = headers.get('Idempotency-Key')
    const of = JSON.stringify(body)
    const known = jobs.get(key)
    if (known === undefined) jobs.set(key, of)
    else if (known !== of) return reason(409, 'idempotency_mismatch')
    return answer(NEW_JOB, known === undefined ? 201 : 200)(body, headers)
  }
  return { start, jobs }
}
/** The job an earlier press made: the server answers its key with it for ever, with 200 (`jobs/routes.py`). */
const OLD_JOB = { ...NEW_JOB, id: '99999999-9999-4999-8999-999999999999' }
const earlier = (state: string) => answer({ ...OLD_JOB, state }, 200)
const STATES = ['completed', 'failed', 'cancelled', 'expired']

describe.each(CASES)('$name', (one) => {
  it('with no answer says what may have happened, keeps what was typed, and starts once with one key', async () => {
    const { sent } = await begin(one, firstThen(never, STARTED))
    expect(sent()).toHaveLength(1)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await pass(ANSWER_TIMEOUT_MS)
    expect(alertsText()).toContain('We got no answer.')
    expect(alertsText()).toContain(`Press ${one.button} again`)
    if (one.says) expect(alertsText()).toMatch(one.says)
    one.kept?.()
    expect(window.location.pathname).toBe(one.url)

    await press(exactly(one.button))
    expect(sent()).toHaveLength(2)
    const [first, second] = sent()
    expect(first?.headers.get('Idempotency-Key')).toMatch(/^[A-Za-z0-9_-]{16,64}$/)
    expect(second?.headers.get('Idempotency-Key')).toBe(first?.headers.get('Idempotency-Key'))
    expect(second?.body).toEqual(first?.body)
    expect(window.location.pathname).toBe(one.lands)
  })

  it('says so when the first did start with something else chosen', async () => {
    const { sent } = await begin(one, () => reason(409, 'idempotency_mismatch'))
    expect(sent()).toHaveLength(1)
    expect(alertsText()).toContain('An earlier try did start after all, with what you had chosen then.')
    one.kept?.()
    expect(window.location.pathname).toBe(one.url)
  })

  const link = () => within(screen.getByTestId('unknown-outcome')).queryByRole('link')
  // Left before the answer, and back when the job is over: that job is not what this press asked for.
  const state = STATES[CASES.indexOf(one) % STATES.length] ?? ''
  it(`left, and back when its job is ${state}: says so, claims nothing, and the next press is a new start`, async () => {
    const before = await begin(one, never)
    const key = before.sent()[0]?.headers.get('Idempotency-Key')
    cleanup()

    const routes = { ...one.routes, [`GET /api/jobs/${OLD_JOB.id}`]: jobBody(state, { id: OLD_JOB.id }) }
    const { sent } = await begin({ ...one, routes }, firstThen(earlier(state), STARTED))
    expect(sent().map((c) => c.headers.get('Idempotency-Key'))).toEqual([key])
    expect(alertsText()).toContain(
      `An earlier try did start after all, ${state === 'completed' ? 'and it finished' : 'but it stopped'}. This time nothing was started.`,
    )
    expect(alertsText()).toContain(`To start a new one, press ${one.button}.`)
    // On the class's own page there is nothing to open.
    if (one.url === PAGE) expect(link()).toBeNull()
    else expect(link()).toHaveAttribute('href', PAGE)
    expect(window.location.pathname).toBe(one.url)
    one.kept?.()

    await press(exactly(one.button))
    expect(sent()).toHaveLength(2)
    expect(sent()[1]?.headers.get('Idempotency-Key')).not.toBe(key)
    expect(window.location.pathname).toBe(one.lands)
  })

  const alone = one.stopsFirst ? 0 : 1
  it(`left during the session read before it: starts ${String(alone)} times, and leaves the user where they are`, async () => {
    const session = heldSession(SIGNED_IN)
    const { sent } = await begin(one, STARTED, session, true)
    await goTo('/en/nowhere')
    expect(sent()).toHaveLength(0)
    await session.give()
    await pass(1000)
    expect(sent()).toHaveLength(alone)
    expect(window.location.pathname).toBe('/en/nowhere')
  })

  it('left during that read, back, and pressed again before the first went out: one job', async () => {
    const session = heldSession(SIGNED_IN)
    const server = keyed()
    const { sent } = await begin(one, server.start, session, true)
    await goTo('/en/nowhere')
    session.release()
    await goTo(one.url)
    await pass(1000)
    await one.fill?.()
    await settle()
    expect(sent()).toHaveLength(0)
    await press(exactly(one.button))
    expect(sent()).toHaveLength(1)
    expect(window.location.pathname).toBe(one.lands)
    await session.give()
    await pass(1000)
    expect(sent()).toHaveLength(1 + alone)
    const [second, first = second] = sent()
    expect(first?.headers.get('Idempotency-Key')).toBe(second?.headers.get('Idempotency-Key'))
    expect(first?.body).toEqual(second?.body)
    expect(server.jobs.size).toBe(1)
    expect(window.location.pathname).toBe(one.lands)
  })

  it('left, and back while its job still runs: goes to that job', async () => {
    const before = await begin(one, never)
    cleanup()
    const routes = { ...one.routes, [`GET /api/jobs/${OLD_JOB.id}`]: jobBody('running', { id: OLD_JOB.id }) }
    const { sent } = await begin({ ...one, routes }, earlier('running'))
    expect(sent()).toHaveLength(1)
    expect(sent()[0]?.headers.get('Idempotency-Key')).toBe(before.sent()[0]?.headers.get('Idempotency-Key'))
    expect(window.location.pathname).toBe(one.lands.replace(NEW_JOB.id, OLD_JOB.id))
  })
})
