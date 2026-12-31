import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { APPROVED, COMPOSER_PAGE, FILL, FILLED, composerRoutes, type Routes } from '../test/composerRoutes'
import { CLASS_PATH, REV1 } from '../test/classFixtures'
import { goTo, heldSession } from '../test/adminLeaving'
import { SIGNED_IN, json, reason } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, jobBody, openStream } from '../test/jobFixtures'
import { firstThen, later, lost, never, open, pass, press, settle } from '../test/openApp'

// What the instructor presses in the class builder, with no answer (#1652): Find songs again, Create the
// playlist again, the music question and Continue without music.

const RESUME = `${CLASS_PATH}/resume-songs`
const MUSIC = `${CLASS_PATH}/music`
const JOB2 = 'e2222222-2222-4222-8222-222222222222'
const FAILED = { fill_songs: FILLED, songs: APPROVED, phase2: { state: 'failed' } }
const EXPIRED = { fill_songs: FILLED, songs: { ...APPROVED, state: 'expired' } }
const UNDECIDED = { music_decision: { state: 'undecided', choice: null, playlists: 0 } }
const DECIDED = { music_decision: { state: 'decided', choice: 'pick', playlists: 0 } }
const jobTwo = (state: string) => ({ job_id: JOB2, kind: 'design_with_songs', state })
const notice = () => screen.queryByTestId('unknown-outcome')

const page = async (cls: Record<string, unknown>, routes: Routes) => {
  const { now, routes: base } = composerRoutes(cls)
  const api = await open(COMPOSER_PAGE, { ...base, ...routes })
  return { api, now }
}
const late = async () => {
  await pass(ANSWER_TIMEOUT_MS)
  await settle()
}

/** Taken before any test fakes the timers. */
const realTimeout = globalThis.setTimeout

/** The first press of a button that stands under the ride (#1688): it is there once the ride's read answered, however late. */
const pressUnderRide = async (name: string) => {
  for (let i = 0; i < 100 && screen.queryByRole('button', { name }) === null; i += 1) {
    await act(() => new Promise<void>((done) => realTimeout(done, 10)))
    await settle()
  }
  await press(name)
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Create the playlist again', () => {
  const NAME = 'Create the playlist again'

  it('can be pressed again after a late answer, and then asks for the same job', async () => {
    const { api } = await page(FAILED, { [`POST ${RESUME}`]: firstThen(never, () => json(jobTwo('queued'), 200)) })
    await pressUnderRide(NAME)
    expect(screen.getByRole('button', { name: NAME })).toBeDisabled()
    await late()
    expect(notice()).toHaveTextContent('Press Create the playlist again once more')
    await press(NAME)
    const [first, second] = api.to('POST', RESUME)
    expect(second!.headers.get('Idempotency-Key')).toBe(first!.headers.get('Idempotency-Key'))
    expect(notice()).toBeNull()
  })

  it('says that an earlier one is over, instead of nothing, and then starts another', async () => {
    const { api } = await page(FAILED, { [`POST ${RESUME}`]: firstThen(lost, () => json(jobTwo('failed'), 200), () => json(jobTwo('queued'), 201)) })
    await pressUnderRide(NAME)
    await press(NAME)
    expect(notice()).toHaveTextContent('An earlier try did start after all, but it stopped.')
    expect(notice()).toHaveTextContent(`To start a new one, press ${NAME}.`)
    await press(NAME)
    const keys = api.to('POST', RESUME).map((call) => call.headers.get('Idempotency-Key'))
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })

  it('says nothing when the class shows the job that the lost press started', async () => {
    const { now, routes } = composerRoutes(FAILED)
    await open(COMPOSER_PAGE, {
      ...routes,
      [`GET /api/jobs/${JOB2}`]: jobBody('running', { id: JOB2, kind: 'design_with_songs' }),
      [`GET /api/jobs/${JOB2}/events`]: openStream,
      [`POST ${RESUME}`]: () => {
        now.cls = { ...FAILED, phase2: null, open_job_id: JOB2, open_job: { id: JOB2, kind: 'design_with_songs', state: 'running' } }
        throw new TypeError('Failed to fetch')
      },
    })
    await pressUnderRide(NAME)
    await settle()
    expect(screen.queryByRole('button', { name: NAME })).toBeNull()
    expect(notice()).toBeNull()
  })
})

describe('Find songs again', () => {
  const NAME = 'Find songs again'

  it('can be pressed again after a lost answer, and a search that is at work is no error', async () => {
    const { api } = await page(EXPIRED, { [`POST ${FILL}`]: firstThen(lost, () => reason(409, 'class_busy')) })
    await pressUnderRide(NAME)
    expect(notice()).toHaveTextContent('Press Find songs again once more')
    const reads = api.to('GET', CLASS_PATH).length
    await press(NAME)
    expect(api.to('POST', FILL).map((call) => call.body)).toEqual(Array(2).fill({ base_revision_id: REV1, retry: true }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(api.to('GET', CLASS_PATH).length).toBeGreaterThan(reads)
  })

  it('has nothing more to say once the class shows a new job, also after that one failed', async () => {
    const { now, routes } = composerRoutes(EXPIRED)
    let state = 'running'
    const api = await open(COMPOSER_PAGE, {
      ...routes,
      [`GET /api/jobs/${JOB2}`]: () => jobBody(state, { id: JOB2, kind: 'design_with_songs' }),
      [`GET /api/jobs/${JOB2}/events`]: openStream,
      [`POST ${FILL}`]: () => {
        now.cls = { ...EXPIRED, open_job_id: JOB2, open_job: { id: JOB2, kind: 'design_with_songs', state: 'running' } }
        throw new TypeError('Failed to fetch')
      },
    })
    await pressUnderRide(NAME)
    await settle()
    expect(screen.queryByRole('button', { name: NAME })).toBeNull()
    state = 'failed'
    now.cls = EXPIRED
    await pass(60_000)
    await settle()
    expect(screen.getByRole('button', { name: NAME })).toBeEnabled()
    expect(notice()).toBeNull()
    expect(api.to('POST', FILL)).toHaveLength(1)
  })

  it.each([NAME, 'Create the playlist again'])('says that the server is busy, not that the plan is full (%s)', async (name) => {
    await page(name === NAME ? EXPIRED : FAILED, { [`POST ${FILL}`]: () => reason(503, 'busy'), [`POST ${RESUME}`]: () => reason(503, 'busy') })
    await pressUnderRide(name)
    expect(screen.getByRole('alert')).toHaveTextContent('The server is busy. Try again in a few seconds.')
  })

  it('says why when the first press is refused as busy', async () => {
    await page(EXPIRED, { [`POST ${FILL}`]: () => reason(409, 'class_busy') })
    await pressUnderRide(NAME)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})

describe('the music question', () => {
  const pick = () => press('Choose it for me')

  it('takes the answer as given when the class has it', async () => {
    const { now, routes } = composerRoutes(UNDECIDED)
    const api = await open(COMPOSER_PAGE, {
      ...routes,
      [`POST ${FILL}`]: { job_id: JOB_ID },
      [`PUT ${MUSIC}`]: () => {
        now.cls = DECIDED
        return new Promise(() => undefined)
      },
    })
    await pick()
    await late()
    expect(api.to('PUT', MUSIC)).toHaveLength(1)
    expect(api.to('POST', FILL)).toHaveLength(1)
    expect(screen.queryByTestId('music-question')).toBeNull()
  })

  it('may be answered again only when no answer can come any more', async () => {
    const answer = later()
    const { api } = await page(UNDECIDED, { [`PUT ${MUSIC}`]: answer.handler })
    await pick()
    await late()
    const question = within(screen.getByTestId('music-question'))
    expect(notice()).toHaveTextContent('the change had not gone through, but it still can')
    expect(question.getByRole('button', { name: 'Choose it for me' })).toBeDisabled()
    fireEvent.click(question.getByRole('button', { name: 'Continue without music' }))
    await settle()
    expect(api.to('POST', '/api/jobs')).toHaveLength(0)
  })

  it('may be answered again after the connection broke', async () => {
    const { api } = await page(UNDECIDED, { [`PUT ${MUSIC}`]: lost })
    await pick()
    await settle()
    expect(notice()).toHaveTextContent('You can try again: doing it twice does no harm.')
    await pick()
    expect(api.to('PUT', MUSIC)).toHaveLength(2)
  })

  it('is not sent any more when the page was left before it went out', async () => {
    const { routes } = composerRoutes(UNDECIDED)
    const session = heldSession(SIGNED_IN)
    const api = await open(COMPOSER_PAGE, { ...routes, 'GET /api/auth/session': session.route, [`PUT ${MUSIC}`]: {} })
    session.hold()
    await pick()
    await goTo('/en/nowhere')
    await session.give()
    await pass(1000)
    expect(api.to('PUT', MUSIC)).toHaveLength(0)
  })
})

describe('Continue without music', () => {
  const NAME = 'Continue without music'
  const NEW = '55555555-5555-4555-8555-555555555555'

  it('makes one class, however often it is pressed after a lost answer', async () => {
    const { api } = await page(UNDECIDED, { 'POST /api/jobs': firstThen(lost, () => json(jobBody('queued', { kind: 'interpret_request', class_id: NEW }), 200)) })
    await press(NAME)
    expect(notice()).toHaveTextContent('Press Continue without music again')
    expect(window.location.pathname).toContain(CLASS_ID)
    await press(NAME)
    const [first, second] = api.to('POST', '/api/jobs')
    expect(second!.headers.get('Idempotency-Key')).toBe(first!.headers.get('Idempotency-Key'))
    expect(window.location.pathname).toContain(NEW)
  })

  it.each([
    ['before', false],
    ['after', true],
  ])('never takes someone away who gave another answer: the class is told of (%s that answer is stored)', async (_when, first) => {
    const made = later()
    const put = later()
    const { routes } = composerRoutes(UNDECIDED)
    await open(COMPOSER_PAGE, { ...routes, 'POST /api/jobs': made.handler, [`PUT ${MUSIC}`]: put.handler })
    await press(NAME)
    await late()
    await press('Choose it for me')
    if (first) await put.give({})
    await made.give(json(jobBody('queued', { kind: 'interpret_request', class_id: NEW }), 201))
    expect(window.location.pathname).toContain(CLASS_ID)
    expect(notice()).toHaveTextContent('An earlier try did start after all, with what you had chosen then.')
    expect(screen.getByRole('link', { name: 'Open the class' })).toHaveAttribute('href', `/en/classes/${NEW}`)
  })
})
