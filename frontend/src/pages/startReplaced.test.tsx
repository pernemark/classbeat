import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rememberCsrfToken } from '../api/client'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { timing } from '../components/swedebeat/useNextStep'
import { classBody, classRoutes, REV1 } from '../test/classFixtures'
import { json, reason, SIGNED_IN, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, jobBody, openStream } from '../test/jobFixtures'
import { DRAFT_MIX } from '../test/mixFixtures'
import { firstThen, later, lost, open, pass, press, settle } from '../test/openApp'
import { BRIEF, CLASS_PATH, HASH, LIST_ID, LIST_PATH, NEW_JOB, SPOTIFY_STATUS_OK, connectionsBody, listBody, waitingJob } from '../test/songFixtures'

// Two starts send another write first: the waiting songs are stopped, the Swedebeat step is opened. When that
// one is late the button works again (#1652), so its answer can come after a newer press is done, whose key is
// dropped by then. The older press must not go on: it would start a second job with a key of its own.

type Routes = Record<string, Handler | object>
const SONGS = { state: 'approved', job_id: null, revision_id: LIST_ID, content_hash: HASH, expires_at: null }
const keysOf = (calls: { headers: Headers }[]) => calls.map((c) => c.headers.get('Idempotency-Key'))
const storedKeys = () => Object.keys(window.sessionStorage).filter((name) => name.includes('again-key'))

beforeEach(() => {
  vi.useFakeTimers()
  timing.pollMs = 1
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  window.sessionStorage.clear()
})

describe('I made it', () => {
  const MATCH_ID = '77777777-7777-4777-8777-777777777777'
  const HANDOFF = `${CLASS_PATH}/swedebeat-handoff`
  const step = (extra: object = {}) => ({
    state: 'open', verdict: null, mix_id: null, candidates: [], missing_positions: [], analysed_sec: null, expected_low_sec: null,
    expected_high_sec: null, expires_at: '2026-11-09T10:00:00Z', checked_at: null, ...extra,
  })
  const CHECKED = step({ checked_at: '2026-11-02T10:00:00Z', verdict: 'not_found' })
  const swedebeat = { id: 'c0000000-0000-4000-8000-000000000003', provider: 'swedebeat', status: 'connected', account: 'a@example.test', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }
  const page = (opening: Handler) =>
    open(`/en/classes/${CLASS_ID}`, {
      ...classRoutes({ cls: { songs: SONGS, swedebeat_match: { revision_id: MATCH_ID, approved: true } } }),
      [`GET ${LIST_PATH}`]: listBody({ status: 'approved' }),
      [`GET ${CLASS_PATH}/revisions/${MATCH_ID}`]: { id: MATCH_ID, number: 3, kind: 'swedebeat_match', parent_id: LIST_ID, content_hash: HASH, found: 1, unsure: 0, missing: 0, swedebeat_sec: 700, songs: [] },
      'GET /api/connections': { connections: [...connectionsBody().connections, swedebeat], swedebeat: { enabled: true, available: true, uses_swedebeat: true } },
      [`GET ${HANDOFF}`]: firstThen(() => reason(404, 'not_found'), CHECKED),
      [`POST ${HANDOFF}`]: firstThen(opening, () => json(step(), 201)),
      [`POST ${HANDOFF}/check`]: () => json({ handoff: null, job_id: NEW_JOB.id }, 202),
      [`GET /api/jobs/${NEW_JOB.id}`]: { ...jobBody('completed', { kind: 'verify_handoff' }), id: NEW_JOB.id },
    })

  it('checks once, and shows what that check found, when the older press is answered last', async () => {
    const first = later()
    const api = await page(first.handler)
    await pass(1000)
    await press('I made it')
    await pass(ANSWER_TIMEOUT_MS)
    await press('I made it')
    await pass(3000)
    expect(api.to('POST', `${HANDOFF}/check`)).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled()
    await first.give(json(step(), 201))
    await pass(100)
    expect(api.to('POST', `${HANDOFF}/check`)).toHaveLength(1)
    expect(storedKeys()).toEqual([])
    // The step of the older press is from before the check: it does not come back.
    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'I made it' })).toBeNull()
  })

  it('checks nothing when the page is left before the step was opened', async () => {
    const first = later()
    const api = await page(first.handler)
    await pass(1000)
    await press('I made it')
    cleanup()
    await first.give(json(step(), 201))
    expect(api.to('POST', `${HANDOFF}/check`)).toHaveLength(0)
  })
})

describe('Ask for changes', () => {
  const JOB = `/api/jobs/${JOB_ID}`
  const cancelled = () => json(jobBody('cancelled', { kind: 'design_with_songs' }))
  const STARTED = () => json({ ...NEW_JOB, job_id: NEW_JOB.id, kind: 'design_with_songs' }, 201)
  const page = async (routes: Routes) => {
    const api = await open(`/en/jobs/${JOB_ID}`, {
      ...classRoutes({ cls: { songs: SONGS } }),
      [`GET ${JOB}`]: waitingJob(),
      [`GET ${JOB}/events`]: openStream,
      [`GET ${CLASS_PATH}`]: classBody({ brief: BRIEF }),
      [`GET ${LIST_PATH}`]: listBody(),
      'GET /api/connections': connectionsBody(),
      'GET /api/connections/spotify': SPOTIFY_STATUS_OK,
      [`POST ${JOB}/cancel`]: cancelled,
      'POST /api/jobs': STARTED,
      [`GET /api/jobs/${NEW_JOB.id}`]: { ...jobBody('cancelled', { kind: 'design_with_songs' }), id: NEW_JOB.id },
      ...routes,
    })
    await pass(1000)
    fireEvent.click(screen.getByRole('button', { name: 'Replace Rolling <i>hills</i>' }))
    note('older note')
    await settle()
    return api
  }
  const note = (value: string) => {
    fireEvent.change(screen.getByLabelText(/What to change/), { target: { value } })
  }
  const STOPPED = 'The songs were stopped, but the new search did not start. Press Ask for changes again.'

  it('starts one search, with the newer note, when the older press is answered last', async () => {
    const first = later()
    const api = await page({ [`POST ${JOB}/cancel`]: firstThen(first.handler, cancelled) })
    await press('Ask for changes')
    await pass(ANSWER_TIMEOUT_MS)
    note('newer note')
    await press('Ask for changes')
    await pass(500)
    expect(window.location.pathname).toBe(`/en/jobs/${NEW_JOB.id}`)
    await first.give(cancelled())
    await pass(500)
    const sent = api.to('POST', '/api/jobs')
    expect(sent).toHaveLength(1)
    expect(JSON.stringify(sent[0]?.body)).toContain('newer note')
    expect(storedKeys()).toEqual([])
    expect(window.location.pathname).toBe(`/en/jobs/${NEW_JOB.id}`)
  })

  it('does not send the older search again while the class was still settling', async () => {
    const first = later()
    const api = await page({
      'POST /api/jobs': firstThen(first.handler, firstThen(() => reason(409, 'open_job_limit'), STARTED)),
    })
    await press('Ask for changes')
    await pass(ANSWER_TIMEOUT_MS)
    note('newer note')
    await press('Ask for changes')
    expect(api.to('POST', '/api/jobs')).toHaveLength(2)
    await first.give(reason(409, 'class_busy'))
    await pass(10_000)
    expect(api.to('POST', '/api/jobs')).toHaveLength(2)
  })

  it('does not send the older search again after a newer press when its security token was refused', async () => {
    const first = later()
    const api = await page({ 'POST /api/jobs': firstThen(first.handler, STARTED) })
    await press('Ask for changes')
    await pass(ANSWER_TIMEOUT_MS)
    note('newer note')
    await press('Ask for changes')
    expect(api.to('POST', '/api/jobs')).toHaveLength(2)
    // `api/client.ts` reads the session and sends the same once more, by now with a key that is dropped.
    await first.give(reason(403, 'csrf_token_invalid'))
    await pass(1000)
    expect(api.to('POST', '/api/jobs')).toHaveLength(2)
  })

  it('says that the songs were stopped when the search could not be sent', async () => {
    const connection = { stopped: false, down: false, back: false }
    const api = await page({
      [`POST ${JOB}/cancel`]: () => {
        connection.stopped = true
        return cancelled()
      },
      'GET /api/auth/session': () => (connection.down ? Promise.reject(new TypeError('Failed to fetch')) : SIGNED_IN),
      // The last read before the search is sent.
      [`GET ${CLASS_PATH}`]: () => {
        if (connection.stopped && !connection.back) {
          connection.down = true
          rememberCsrfToken(null)
        }
        return classBody({ brief: BRIEF })
      },
    })
    await press('Ask for changes')
    expect(api.to('POST', '/api/jobs')).toHaveLength(0)
    expect(screen.getByRole('alert')).toHaveTextContent(STOPPED)
    connection.down = false
    connection.back = true
    await press('Ask for changes')
    expect(api.to('POST', '/api/jobs')).toHaveLength(1)
  })

  it('says the same when the class could not be read for the search', async () => {
    const api = await page({ [`GET ${CLASS_PATH}`]: () => reason(503, 'x') })
    await press('Ask for changes')
    expect(api.to('POST', `${JOB}/cancel`)).toHaveLength(1)
    expect(api.to('POST', '/api/jobs')).toHaveLength(0)
    expect(screen.getByRole('alert')).toHaveTextContent(STOPPED)
  })

  it('does not say that no search started when an earlier one may have', async () => {
    const reads = { fail: false }
    const api = await page({
      'POST /api/jobs': lost,
      [`GET ${CLASS_PATH}`]: () => (reads.fail ? reason(503, 'x') : classBody({ brief: BRIEF })),
    })
    await press('Ask for changes')
    note('newer note')
    reads.fail = true
    await press('Ask for changes')
    expect(api.to('POST', '/api/jobs')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('the new search may have started')
    expect(keysOf(api.to('POST', '/api/jobs'))[0]).toBe(window.sessionStorage.getItem(storedKeys()[0] ?? ''))
  })
})

it('approving outputs again after the page showed how the earlier start ended takes one press', async () => {
  const OUTPUTS = `${CLASS_PATH}/outputs`
  const ended = { revision_id: REV1, output: 'spotify_playlist', attempt: 1, state: 'failed', actions: ['retry'], note: null, category: 'rate_limited' }
  const api = await open(`/en/classes/${CLASS_ID}`, {
    ...classRoutes({ cls: { studio: true } }),
    'GET /api/connections': connectionsBody(),
    [`GET ${CLASS_PATH}/timeline`]: {
      revision_id: REV1, content_hash: HASH, ...DRAFT_MIX, duration_sec: 1320, workout_sec: 1200, tracks: [], crossfades: [], intervals: [],
    },
    [`GET ${CLASS_PATH}/spotify-sync/${REV1}`]: { working_copy: null, final: null },
    [`GET ${OUTPUTS}`]: { enabled_outputs: ['spotify_playlist'], outputs: [ended] },
    [`POST ${OUTPUTS}`]: firstThen(
      () => json({ job_id: JOB_ID, class_id: CLASS_ID, kind: 'produce_outputs', state: 'failed' }),
      () => json({ ...NEW_JOB, job_id: NEW_JOB.id, kind: 'produce_outputs' }, 201),
    ),
  })
  await pass(1000)
  await press('Approve and create')
  expect(new Set(keysOf(api.to('POST', OUTPUTS))).size).toBe(2)
  expect(window.location.pathname).toBe(`/en/jobs/${NEW_JOB.id}`)
})
