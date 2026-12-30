import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { timing } from '../components/swedebeat/useNextStep'
import { classBody, classRoutes, REV1 } from '../test/classFixtures'
import { goTo, heldSession } from '../test/adminLeaving'
import { SIGNED_IN, json, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, jobBody, openStream } from '../test/jobFixtures'
import { DRAFT_MIX, PREVIEW_PATH, previewBody } from '../test/mixFixtures'
import { firstThen, lost, never, open, pass, press, settle } from '../test/openApp'
import { CLASS_PATH, HASH, LIST_ID, LIST_PATH, NEW_JOB, connectionsBody, listBody, waitingJob } from '../test/songFixtures'

// The changes on the song, studio, Swedebeat and design pages that start no job by themselves (#1652). When the
// answer is lost the page reads what became of it, says only what it read, and goes on when it went through.

const JOB = `/api/jobs/${JOB_ID}`
const PAGE = `/en/classes/${CLASS_ID}`
const JOB_PAGE = `/en/jobs/${JOB_ID}`
const MATCH_ID = '77777777-7777-4777-8777-777777777777'
const HANDOFF = `${CLASS_PATH}/swedebeat-handoff`
const STUDIO_LIST = `${CLASS_PATH}/studio-songs/${LIST_ID}`
const SYNC = `${CLASS_PATH}/spotify-sync/${LIST_ID}`
const SONGS = { state: 'approved', job_id: null, revision_id: LIST_ID, content_hash: HASH, expires_at: null }
const APPROVED_AT = { approved_at: '2026-10-30T10:00:00Z' }

type Routes = Record<string, Handler | object>
interface Case {
  name: string
  url: string
  /** The page, by whether the change went through. */
  routes: (went: () => boolean) => Routes
  /** Where the page reads what became of the change, and where the change is sent. */
  read: string
  to: string
  before?: () => Promise<void>
  button: string
  /** What the notice says when the change was not there, and when nothing could be read. */
  not: string
  unread: string
  /** The words on the button that looks again. */
  look: string
  /** Not sent again before the state was read. */
  sure?: boolean
  /** Not sent any more once it is gone from the page: the server cannot tell a late one from a newer one. */
  whileShown?: boolean
  went: () => void
}

const WRITE = { not: 'the change had not gone through', unread: 'we cannot tell whether the change went through', look: 'Check again' }
const APPROVE = { ...WRITE, not: 'the songs were not approved' }

const studioList = {
  revision_id: LIST_ID, content_hash: HASH, target_sec: 600, total_sec: 580, rounds: 1, note: '', approvable: true,
  evidence: { state: 'ok', sent: 3, missing_first: 0, missing: 0, anyway: false }, songs: [],
}
const suspected = { ...studioList, approvable: false, evidence: { state: 'suspected_unavailable', sent: 3, missing_first: 3, missing: 3, anyway: false } }
const studioPage = (list: object, job: () => object, sync: () => object = () => ({ working_copy: null, final: null })): Routes => ({
  [`GET ${JOB}`]: job,
  [`GET ${JOB}/events`]: openStream,
  [`GET ${STUDIO_LIST}`]: list,
  [`GET ${SYNC}`]: sync,
  [`POST ${STUDIO_LIST}/design`]: () => json({ ...NEW_JOB, job_id: NEW_JOB.id, revision_id: null, designed: false }, 201),
  [`GET /api/jobs/${NEW_JOB.id}`]: { ...NEW_JOB, kind: 'studio_design' },
  [`GET /api/jobs/${NEW_JOB.id}/events`]: openStream,
})

const connections = {
  connections: [
    ...connectionsBody().connections,
    { id: 'c0000000-0000-4000-8000-000000000003', provider: 'swedebeat', status: 'connected', account: 'a@example.test', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null },
  ],
  swedebeat: { enabled: true, available: true, uses_swedebeat: true },
}
const handoff = (extra: Record<string, unknown> = {}) => ({
  state: 'checked', verdict: 'too_short', mix_id: 'mix-1', candidates: ['mix-1'], missing_positions: [], analysed_sec: null,
  expected_low_sec: null, expected_high_sec: null, expires_at: '2026-11-09T10:00:00Z', checked_at: '2026-11-02T10:00:00Z', ...extra,
})
const swedebeat = (approved: () => boolean, step: Handler | object): Routes => ({
  ...classRoutes({ cls: { songs: SONGS } }),
  [`GET ${CLASS_PATH}`]: () => classBody({ songs: SONGS, swedebeat_match: { revision_id: MATCH_ID, approved: approved() } }),
  [`GET ${LIST_PATH}`]: listBody({ status: 'approved' }),
  [`GET ${CLASS_PATH}/revisions/${MATCH_ID}`]: {
    id: MATCH_ID, number: 3, kind: 'swedebeat_match', parent_id: LIST_ID, content_hash: HASH, found: 1, unsure: 0, missing: 0, swedebeat_sec: 700,
    songs: [{ position: 1, status: 'missing', wanted: { title: 'Wanted', artist: 'Artist' }, swedebeat: null }],
  },
  'GET /api/connections': connections,
  'GET /api/music/swedebeat-mixes': { mixes: [{ mix_id: 'mix-1', name: 'My mix', duration_seconds: 500, analysed: true }] },
  [`GET ${HANDOFF}`]: step,
})

const output = (extra: Record<string, unknown> = {}) => ({
  revision_id: REV1, output: 'swedebeat_playlist', attempt: 1, state: 'in_doubt', actions: ['check_again', 'create_another'], note: 'may_exist', ...extra,
})

const CASES: Case[] = [
  {
    name: 'the approval of songs',
    url: JOB_PAGE,
    routes: (went) => ({
      [`GET ${JOB}`]: () => (went() ? waitingJob({ state: 'running', ...APPROVED_AT }) : waitingJob()),
      [`GET ${JOB}/events`]: openStream,
      [`GET ${LIST_PATH}`]: listBody(),
      'GET /api/connections': connectionsBody(),
    }),
    read: JOB,
    to: `${JOB}/approve`,
    button: 'Approve songs',
    ...APPROVE,
    went: () => {
      expect(screen.queryByRole('button', { name: 'Approve songs' })).toBeNull()
      expect(screen.getByTestId('progress')).toBeInTheDocument()
    },
  },
  {
    name: 'stopping a design',
    url: JOB_PAGE,
    routes: (went) => ({
      [`GET ${JOB}`]: () => jobBody('running', { cancel_requested: went() }),
      [`GET ${JOB}/events`]: openStream,
    }),
    read: JOB,
    to: `${JOB}/cancel`,
    button: 'Stop designing',
    not: 'still going on',
    unread: 'we cannot tell whether the work is stopping',
    look: 'Check again',
    sure: true,
    went: () => { expect(screen.getByTestId('progress')).toHaveTextContent('Stopping.') },
  },
  {
    name: 'the approval of a studio list',
    url: JOB_PAGE,
    routes: (went) => studioPage(studioList, () => waitingJob({ kind: 'studio_songs', ...(went() ? APPROVED_AT : {}) })),
    read: JOB,
    to: `${JOB}/approve`,
    button: 'Approve songs',
    ...APPROVE,
    went: () => { expect(window.location.pathname).toBe(`/en/jobs/${NEW_JOB.id}`) },
  },
  {
    name: 'stopping a studio list to try later',
    url: JOB_PAGE,
    routes: (went) => studioPage(suspected, () => waitingJob({ kind: 'studio_songs', cancel_requested: went() })),
    read: JOB,
    to: `${JOB}/cancel`,
    button: 'Try again later',
    ...WRITE,
    went: () => { expect(screen.getByText(/Stopped\. Nothing was changed\./)).toBeInTheDocument() },
  },
  {
    name: 'a Spotify sync once more',
    url: JOB_PAGE,
    routes: (went) =>
      studioPage(
        studioList,
        () => waitingJob({ kind: 'studio_songs' }),
        () => ({ working_copy: { state: went() ? 'synced' : 'failed', detail: null }, final: null }),
      ),
    read: SYNC,
    to: `${SYNC}/working_copy`,
    button: 'Sync again',
    ...WRITE,
    went: () => { expect(screen.getByTestId('studio-sync-working_copy-state')).toHaveTextContent('up to date') },
  },
  {
    name: 'one more output of a kind that may exist',
    url: PAGE,
    routes: (went) => ({
      ...classRoutes({ cls: { studio: true } }),
      'GET /api/connections': connections,
      [`GET ${CLASS_PATH}/timeline`]: {
        revision_id: REV1, content_hash: HASH, ...DRAFT_MIX, duration_sec: 1320, workout_sec: 1200, tracks: [], crossfades: [], intervals: [],
      },
      [`POST ${PREVIEW_PATH}`]: previewBody(),
      [`GET ${CLASS_PATH}/spotify-sync/${REV1}`]: { working_copy: null, final: null },
      [`GET ${CLASS_PATH}/outputs`]: () => ({
        enabled_outputs: ['swedebeat_playlist'],
        outputs: [went() ? output({ attempt: 2, state: 'done', actions: [], note: null }) : output()],
      }),
    }),
    read: `${CLASS_PATH}/outputs`,
    to: `${CLASS_PATH}/outputs/swedebeat_playlist/create-another`,
    before: async () => {
      await press('Create another anyway')
      fireEvent.click(within(screen.getByTestId('studio-duplicate-warning')).getByRole('checkbox'))
      await settle()
    },
    button: 'Create another anyway',
    not: 'nothing had changed here',
    unread: 'we cannot tell what happened',
    look: 'See what happened',
    sure: true,
    whileShown: true,
    went: () => { expect(screen.queryByTestId('studio-duplicate-warning')).toBeNull() },
  },
  {
    name: 'the approval of a Swedebeat selection',
    url: PAGE,
    routes: (went) => swedebeat(went, () => reason(404, 'not_found')),
    read: CLASS_PATH,
    to: `${CLASS_PATH}/swedebeat-match`,
    button: 'Approve this selection',
    ...WRITE,
    went: () => {
      expect(screen.getByText('Selection approved')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Approve this selection' })).toBeNull()
    },
  },
  {
    name: 'saying which Swedebeat mix is right',
    url: PAGE,
    routes: (went) => swedebeat(() => true, () => handoff(went() ? { state: 'verified' } : {})),
    read: HANDOFF,
    to: `${HANDOFF}/override`,
    button: 'That’s the one',
    ...WRITE,
    look: 'See what happened',
    went: () => { expect(screen.getByText('Mix verified')).toBeInTheDocument() },
  },
]

beforeEach(() => {
  vi.useFakeTimers()
  timing.pollMs = 1
  window.sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
  window.sessionStorage.clear()
})

/** The page with its change sent; `then` says what became of it on the server and with the answer. */
async function begin(
  one: Case,
  then: (server: { went: boolean; down: boolean }) => ReturnType<Handler>,
  session = heldSession(SIGNED_IN),
  hold = false,
) {
  const server = { went: false, down: false }
  const routes = one.routes(() => server.went)
  const reading = routes[`GET ${one.read}`]!
  const api = await open(one.url, {
    ...routes,
    [`GET ${one.read}`]: (body, headers) =>
      server.down ? reason(503, 'x') : typeof reading === 'function' ? (reading as Handler)(body, headers) : reading,
    [`POST ${one.to}`]: () => then(server),
    'GET /api/auth/session': session.route,
  })
  await pass(1000)
  await one.before?.()
  if (hold) session.hold()
  await press(one.button)
  return { server, sent: () => api.to('POST', one.to).length }
}
const notice = () => screen.getByTestId('unknown-outcome')

describe.each(CASES)('$name', (one) => {
  it('with no answer is not sent again while the answer can still come', async () => {
    const { sent } = await begin(one, () => new Promise(() => undefined))
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await pass(ANSWER_TIMEOUT_MS)
    expect(notice()).toHaveTextContent('We have no answer yet.')
    expect(screen.getByRole('button', { name: one.button })).toBeDisabled()
    expect(sent()).toBe(1)
  })

  it('says it did not go through when it reads that, and can be sent again', async () => {
    const { sent } = await begin(one, () => lost(undefined, new Headers()))
    expect(notice()).toHaveTextContent(one.not)
    await press(one.button)
    expect(sent()).toBe(2)
  })

  it('claims nothing when it can read nothing, and looks again when asked', async () => {
    const { server, sent } = await begin(one, (s) => {
      s.down = true
      s.went = true
      return lost(undefined, new Headers())
    })
    expect(notice()).toHaveTextContent(one.unread)
    expect(notice()).not.toHaveTextContent('When we looked')
    if (one.sure) expect(screen.getByRole('button', { name: one.button })).toBeDisabled()
    server.down = false
    await press(one.look)
    one.went()
    expect(sent()).toBe(1)
  })

  it('goes on when it did go through', async () => {
    const { sent } = await begin(one, (s) => {
      s.went = true
      return lost(undefined, new Headers())
    })
    one.went()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(sent()).toBe(1)
  })
})

describe.each(CASES)('$name, left during the session read before it', (one) => {
  const times = one.whileShown ? 0 : 1
  it(`is sent ${String(times)} times`, async () => {
    const session = heldSession(SIGNED_IN)
    const { sent } = await begin(one, () => reason(409, 'x'), session, true)
    await goTo('/en/nowhere')
    await session.give()
    await pass(1000)
    expect(sent()).toBe(times)
    expect(window.location.pathname).toBe('/en/nowhere')
  })

  it('back, and pressed again before the first went out: one effect, and the page keeps showing it', async () => {
    const session = heldSession(SIGNED_IN)
    let effects = 0
    const { sent } = await begin(one, (server) => {
      if (server.went) return reason(409, 'x') // or the same answer again: either way nothing changes
      server.went = true
      effects += 1
      return lost(undefined, new Headers())
    }, session, true)
    await goTo('/en/nowhere')
    session.release()
    await goTo(one.url)
    await pass(1000)
    await one.before?.()
    await press(one.button)
    expect(effects).toBe(1)
    one.went()
    await session.give()
    await pass(1000)
    expect(sent()).toBe(1 + times)
    expect(effects).toBe(1)
    one.went()
  })

  it('is sent when the page stays', async () => {
    const session = heldSession(SIGNED_IN)
    const { sent } = await begin(one, () => reason(409, 'x'), session, true)
    expect(sent()).toBe(0)
    await session.give()
    expect(sent()).toBe(1)
  })
})

describe('the check of the mix the user made', () => {
  const MIXES = {
    mixes: [
      { mix_id: 'mix-1', name: 'Old mix', duration_seconds: 900, analysed: true },
      { mix_id: 'mix-2', name: 'Fresh mix', duration_seconds: 700, analysed: true },
    ],
  }
  const step = (check: Handler, live: Handler | object, more: Routes = {}) =>
    open(PAGE, {
      ...swedebeat(() => true, live),
      'GET /api/music/swedebeat-mixes': MIXES,
      [`POST ${HANDOFF}/check`]: check,
      ...more,
    })
  const VERIFIED = () => json({ job_id: null, handoff: handoff({ state: 'verified', verdict: 'ok', mix_id: 'mix-1' }) })

  it('is asked again with the same key and mix after no answer', async () => {
    const api = await step(firstThen(never, VERIFIED), handoff({ verdict: 'not_found', mix_id: null, candidates: [] }))
    fireEvent.click(screen.getByRole('radio', { name: /Old mix/ }))
    await press('Check again')
    await pass(ANSWER_TIMEOUT_MS)
    expect(notice()).toHaveTextContent('The check may have started anyway. Press Check again once more')
    expect(screen.getByRole('radio', { name: /Old mix/ })).toBeChecked()
    await press('Check again')
    const [first, second] = api.to('POST', `${HANDOFF}/check`)
    expect(first?.body).toEqual({ mix_id: 'mix-1' })
    expect(second?.body).toEqual(first?.body)
    expect(second?.headers.get('Idempotency-Key')).toBe(first?.headers.get('Idempotency-Key'))
    expect(screen.getByText('Mix verified')).toBeInTheDocument()
  })

  /** Pressed, left before the answer, and pressed again when that check is `state` and the step holds `found`. */
  const backWhenOver = async (state: string, found: object) => {
    const unchecked = handoff({ state: 'open', verdict: null, mix_id: null, candidates: [], checked_at: null })
    const before = await step(never, unchecked)
    await press('I made it')
    cleanup()
    // The page still shows the step from before that check; the read after the press brings its result.
    const api = await step(firstThen(() => json({ job_id: JOB_ID, handoff: null }, 200), VERIFIED), firstThen(() => json(unchecked), () => json(found)), {
      [`GET ${JOB}`]: jobBody(state),
    })
    await press('I made it')
    return { before, api }
  }

  it('left, and back when it is over: shows what it found, says that nothing was checked now, and checks anew next', async () => {
    const { before, api } = await backWhenOver('completed', handoff({ verdict: 'not_found', mix_id: null, candidates: [] }))
    expect(notice()).toHaveTextContent('An earlier try did start after all, and it finished. This time nothing was started.')
    // The button has another name by now.
    expect(notice()).toHaveTextContent('To start a new one, press Check again.')
    expect(screen.queryByText('Mix verified')).toBeNull()
    await press('Check again')
    const keys = api.to('POST', `${HANDOFF}/check`).map((c) => c.headers.get('Idempotency-Key'))
    expect(keys[0]).toBe(before.to('POST', `${HANDOFF}/check`)[0]?.headers.get('Idempotency-Key'))
    expect(keys[1]).not.toBe(keys[0])
    expect(screen.getByText('Mix verified')).toBeInTheDocument()
  })

  it('left, and back when it verified the mix: names no button, because there is none any more', async () => {
    await backWhenOver('completed', handoff({ state: 'verified', verdict: 'ok', mix_id: 'mix-1' }))
    expect(screen.getByText('Mix verified')).toBeInTheDocument()
    expect(notice()).toHaveTextContent('and it finished. This time nothing was started.')
    expect(notice()).not.toHaveTextContent('To start a new one')
  })

  it('left, and back when it failed: the button has its first name still', async () => {
    const unchecked = handoff({ state: 'open', verdict: null, mix_id: null, candidates: [], checked_at: null })
    await backWhenOver('failed', unchecked)
    expect(notice()).toHaveTextContent('but it stopped. This time nothing was started.')
    expect(notice()).toHaveTextContent('To start a new one, press I made it.')
  })

  it('drops the key of a step that has expired: the next step is another one', async () => {
    const live = { gone: false }
    const api = await step(
      firstThen(lost, () => {
        if (live.gone) return VERIFIED()
        live.gone = true
        return reason(410, 'handoff_expired')
      }),
      handoff({ verdict: 'not_found', mix_id: null, candidates: [] }),
      { [`POST ${HANDOFF}`]: () => handoff({ state: 'open', verdict: null, mix_id: null, candidates: [], checked_at: null }) },
    )
    await press('Check again')
    await press('Check again')
    expect(screen.getAllByText(/This step has expired/).length).toBeGreaterThan(0)
    await press('I made it')
    const keys = api.to('POST', `${HANDOFF}/check`).map((c) => c.headers.get('Idempotency-Key'))
    expect(keys).toHaveLength(3)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[1])
  })
})

it('asks for the preview of a mix again at once when it failed, and keeps the choices (#1652)', async () => {
  const outputs = CASES.find((one) => one.to.endsWith('/create-another'))!
  const answers = { down: true }
  const api = await open(outputs.url, {
    ...outputs.routes(() => false),
    [`POST ${PREVIEW_PATH}`]: () => (answers.down ? lost(undefined, new Headers()) : json(previewBody())),
  })
  await pass(1000)
  const total = screen.getByTestId('mix-total')
  const asked = api.to('POST', PREVIEW_PATH).length
  answers.down = false
  fireEvent.click(within(total).getByRole('button', { name: 'Try again' }))
  await settle()
  const sent = api.to('POST', PREVIEW_PATH)
  expect(sent).toHaveLength(asked + 1)
  expect(sent.at(-1)?.body).toEqual(sent.at(-2)?.body)
  expect(screen.getByTestId('mix-total')).toHaveTextContent('With these choices the mix is')
})
