import { screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { BUSY_WAIT_MS } from '../hooks/composer/useComposerDriver'
import { COMPOSER_PAGE, FILL, FILLED, PENDING, composerRoutes, type Routes } from '../test/composerRoutes'
import { REV1 } from '../test/classFixtures'
import { reason } from '../test/fakeApi'
import { JOB_ID, jobBody, openStream } from '../test/jobFixtures'
import { firstThen, later, lost, never, open, pass, press, settle } from '../test/openApp'
import { HASH } from '../test/songFixtures'

// What the class builder sends by itself, with no answer (#1652): the song search, a stored message, the save
// after the playlist. The server does each once however often it is asked, so "Try again" does no harm.

const MSG = 'd1111111-1111-4111-8111-111111111111'
const SUBMIT = `${PENDING}/${MSG}/submit`
const PHASE2 = 'b9999999-9999-4999-8999-999999999999'
const stored = (status: string) => ({ message_id: MSG, body: 'Longer', status, reason: null, job_id: null, created_at: '2026-11-18T10:00:00Z' })
const running = (kind: string) => ({ open_job_id: JOB_ID, open_job: { id: JOB_ID, kind, state: 'running' } })
const job = (kind: string): Routes => ({ [`GET /api/jobs/${JOB_ID}`]: jobBody('running', { kind }), [`GET /api/jobs/${JOB_ID}/events`]: openStream })
const SAVING = { save_pending: { revision_id: REV1, content_hash: HASH, job_id: PHASE2 }, fill_songs: FILLED }
const notice = () => screen.queryByTestId('unknown-outcome')

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

const steps = [
  { what: 'the song search', cls: {}, waiting: false, path: FILL, text: 'We got no answer when we asked for your songs.', ok: { job_id: JOB_ID } },
  { what: 'a stored message', cls: {}, waiting: true, path: SUBMIT, text: 'We got no answer when we sent your message on.', ok: stored('submitted') },
  { what: 'the save', cls: SAVING, waiting: false, path: '/api/jobs', text: 'We got no answer when we asked to save your class.', ok: jobBody('queued', { kind: 'save_workout' }) },
] as const

describe.each(steps)('$what with no answer', ({ cls, waiting, path, text, ok }) => {
  const page = (routes: Routes) => {
    const { now, routes: base } = composerRoutes(cls)
    if (waiting) now.messages = [stored('pending')]
    return open(COMPOSER_PAGE, { ...base, ...routes }).then((api) => ({ api, now }))
  }

  it('says so once the answer is late, and sends the same again when asked', async () => {
    const { api } = await page({ [`POST ${path}`]: firstThen(never, ok) })
    expect(notice()).toBeNull()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(notice()).toHaveTextContent(text)
    expect(api.to('POST', path)).toHaveLength(1)
    await press('Try again')
    const [first, second, ...more] = api.to('POST', path)
    expect(more).toHaveLength(0)
    expect(second!.body).toEqual(first!.body)
    expect(second!.headers.get('Idempotency-Key')).toBe(first!.headers.get('Idempotency-Key'))
    expect(notice()).toBeNull()
  })

  it('says so when the connection breaks', async () => {
    await page({ [`POST ${path}`]: lost })
    expect(notice()).toHaveTextContent(text)
  })

  it('takes the words away when the answer comes after all', async () => {
    const answer = later()
    await page({ [`POST ${path}`]: answer.handler })
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(notice()).not.toBeNull()
    await answer.give(ok)
    expect(notice()).toBeNull()
  })

  it('offers it again when the server was too busy to take it', async () => {
    const { api } = await page({ [`POST ${path}`]: firstThen(() => reason(503, 'busy'), ok) })
    expect(notice()).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('The server is busy. Try again in a few seconds.')
    expect(api.to('POST', path)).toHaveLength(1)
    await press('Try again')
    expect(api.to('POST', path)).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})

describe('a step that did start, though its answer was lost', () => {
  it('shows the search, and says nothing of the answer', async () => {
    const { now, routes } = composerRoutes()
    const api = await open(COMPOSER_PAGE, {
      ...routes,
      ...job('design_with_songs'),
      [`POST ${FILL}`]: () => {
        now.cls = { ...running('design_with_songs'), fill_songs: FILLED }
        throw new TypeError('Failed to fetch')
      },
    })
    await settle()
    expect(notice()).toBeNull()
    expect(api.to('POST', FILL)).toHaveLength(1)
  })

  it('takes a save that is over by now as done, not as an error', async () => {
    const { routes } = composerRoutes(SAVING)
    const api = await open(COMPOSER_PAGE, { ...routes, 'POST /api/jobs': firstThen(lost, jobBody('completed', { kind: 'save_workout' })) })
    await press('Try again')
    expect(api.to('POST', '/api/jobs')).toHaveLength(2)
    expect(notice()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

})

describe.each(steps)('$what refused because a job is at work', ({ cls, waiting, path, ok }) => {
  const busy = () => reason(409, 'class_busy')
  const setup = () => {
    const made = composerRoutes(cls)
    if (waiting) made.now.messages = [stored('pending')]
    return made
  }

  it('is sent once more when the class shows no job any more', async () => {
    const api = await open(COMPOSER_PAGE, { ...setup().routes, [`POST ${path}`]: firstThen(busy, ok) })
    await settle()
    expect(api.to('POST', path)).toHaveLength(1)
    await pass(BUSY_WAIT_MS)
    await settle()
    expect(api.to('POST', path)).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('is left to the instructor after that, and never sent over and over', async () => {
    const api = await open(COMPOSER_PAGE, { ...setup().routes, [`POST ${path}`]: firstThen(busy, busy, ok) })
    await pass(60_000)
    await settle()
    expect(api.to('POST', path)).toHaveLength(2)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    await press('Try again')
    expect(api.to('POST', path)).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('waits for the job that the class shows', async () => {
    const { now, routes } = setup()
    const api = await open(COMPOSER_PAGE, {
      ...routes,
      ...job('design_draft'),
      [`POST ${path}`]: () => {
        now.cls = { ...cls, ...running('design_draft') }
        return busy()
      },
    })
    await pass(BUSY_WAIT_MS)
    await settle()
    expect(api.to('POST', path)).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
