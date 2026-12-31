import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CLASS_PATH, CONTENT, MOWL_CONNECTION, REV1, classBody, message, revisionBody, summaryBody } from '../test/classFixtures'
import { fakeApi, json, reason } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, SESSION_ROUTES, jobBody, openStream, sse } from '../test/jobFixtures'
import { HASH, LIST_ID, LIST_PATH, listBody } from '../test/songFixtures'
import { renderAt } from '../test/render'

// The ride as the picture of the work on the composer class page (#1665).

const PAGE = `/classes/${CLASS_ID}`
const OK = { status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }
const EVENTS: [number, string, Record<string, unknown>][] = [
  [1, 'claimed', { attempt: 1 }],
  [2, 'stage_started', { stage: 'choose' }],
  [3, 'song_timed', { position: 2, of: 11 }],
  [4, 'song_timed', { position: 5, of: 11 }],
]

interface Over {
  events?: [number, string, Record<string, unknown>][]
  version?: boolean
  kind?: string
  stopped?: boolean
  ended?: { work: string; how: string }
  songs?: Record<string, unknown>
  routes?: Record<string, unknown>
}

/** A composer class with a job running: a song search on its sketch, or the first sketch itself. */
function setup({ events = EVENTS, version = true, kind = 'design_with_songs', stopped = false, ended = { work: 'fill', how: 'stopped' }, songs, routes }: Over = {}) {
  let sent = false
  return fakeApi({
    ...SESSION_ROUTES,
    'GET /api/connections': { connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }], composer_flow: true },
    [`GET ${CLASS_PATH}`]: () =>
      classBody({
        sport: 'cycling',
        composer: true,
        ...(songs === undefined ? {} : { songs }),
        ...(stopped ? {} : { open_job_id: JOB_ID, open_job: { id: JOB_ID, kind, state: 'running' } }),
        ...(version ? { fill_songs: { sketch_revision_id: REV1, attempt: 1, failure: stopped ? 'cancelled' : null, ended: stopped ? ended : null } } : { current_revision_id: null, current_revision_number: null, revision_count: 0 }),
      }),
    [`GET ${CLASS_PATH}/revisions`]: { revisions: version ? [summaryBody(REV1, 1, { origin: 'sketch' })] : [] },
    [`GET ${CLASS_PATH}/messages`]: { messages: [message(1, 'user', 'Forty-five minutes', { job_id: JOB_ID, base_revision_id: null })] },
    [`GET ${CLASS_PATH}/revisions/${REV1}`]: revisionBody(REV1, 1, CONTENT, { origin: 'sketch', provenance: { origin: 'sketch' } }),
    [`GET ${CLASS_PATH}/interpretation`]: { interpret_job_id: JOB_ID, items: [], questions: [] },
    [`GET ${CLASS_PATH}/pending-messages`]: { messages: [] },
    [`GET /api/jobs/${JOB_ID}`]: jobBody('running', { kind }),
    [`GET /api/jobs/${JOB_ID}/events`]: () => {
      if (sent) return openStream()
      sent = true
      return sse(...events)
    },
    [`POST /api/jobs/${JOB_ID}/cancel`]: () => json(jobBody('running', { kind, cancel_requested: true })),
    ...(routes as Record<string, never>),
  })
}

const region = () => within(screen.getByTestId('cw-class'))
const filled = () => [...screen.getByTestId('song-slots').querySelectorAll('[data-filled="true"]')].map((slot) => slot.getAttribute('data-slot'))

describe('a song search on the class page', () => {
  it('draws the ride as the chart with the slots under it, then one line of status', async () => {
    setup()
    renderAt(PAGE)
    expect(await screen.findByText('2 of 11 songs ready')).toBeInTheDocument()
    expect(document.querySelectorAll('.profile-plot')).toHaveLength(1)
    expect(filled()).toEqual(['2', '5'])
    expect(screen.getByTestId('song-slots').children).toHaveLength(11)
    // The ride first, then the slots, the status and Stop, then the parts.
    const order = [
      document.querySelector('.profile-plot')!,
      screen.getByTestId('song-slots'),
      screen.getByTestId('job-status'),
      screen.getByRole('button', { name: 'Stop finding songs' }),
      region().getByTestId('segment-list'),
    ]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(screen.getByText('Choosing the best songs for each part')).toBeInTheDocument()
    expect(screen.queryByText('Finding songs for this shape…')).toBeNull()
    expect(screen.getByText('Keep changing the ride, or leave: the work goes on.')).toBeInTheDocument()
    expect(screen.queryByTestId('profile-detail')).toBeNull()
    expect(screen.queryByTestId('save-area')).toBeNull()
    // With each song only the count is read out again.
    expect(screen.getByTestId('job-status')).toHaveAttribute('aria-atomic', 'false')
  })

  it('shows no slots and no count when the job tells of no song (an older worker)', async () => {
    setup({ events: EVENTS.slice(0, 2) })
    renderAt(PAGE)
    expect(await screen.findByText('Choosing the best songs for each part')).toBeInTheDocument()
    expect(screen.queryByTestId('song-slots')).toBeNull()
    expect(screen.queryByTestId('songs-ready')).toBeNull()
  })

  it('stops the job and says that it is stopping', async () => {
    const api = setup()
    renderAt(PAGE)
    await screen.findByText('2 of 11 songs ready')
    screen.getByRole('button', { name: 'Stop finding songs' }).click()
    await waitFor(() => {
      expect(api.to('POST', `/api/jobs/${JOB_ID}/cancel`)).toHaveLength(1)
    })
    expect(api.to('POST', `/api/jobs/${JOB_ID}/cancel`)[0]?.body).toEqual({ only_while_working: true })
    expect(await screen.findByText('Stopping. This takes a moment.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop finding songs' })).toBeDisabled()
  })

  it('says one thing about the version that does not exist yet, on a first sketch', async () => {
    setup({ version: false, kind: 'design_draft', events: [[1, 'claimed', { attempt: 1 }]] })
    renderAt(PAGE)
    expect(await screen.findByTestId('running-ride')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop designing' })).toBeInTheDocument()
    expect(screen.getByText(/if you stop now, it is normally removed too/)).toBeInTheDocument()
    expect(screen.getAllByText('The class has no version to change yet.')).toHaveLength(1)
    expect(screen.queryByText('No version to save yet.')).toBeNull()
    expect(screen.queryByText('Wait for the running task to finish first.')).toBeNull()
  })

  it('says after a stop what is kept, and brings back what stands above the ride', async () => {
    setup({ stopped: true })
    renderAt(PAGE)
    expect(await screen.findByText('The song search was stopped. The ride is kept, and nothing was used up.')).toBeInTheDocument()
    // Under the ride, where the slots and Stop were, so that the ride keeps its place (#1688).
    const again = screen.getByRole('button', { name: 'Find songs again' })
    expect(screen.getByTestId('profile').compareDocumentPosition(again) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('segment-list').compareDocumentPosition(again) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    expect(screen.getByTestId('save-area')).toBeInTheDocument()
    expect(screen.queryByTestId('running-ride')).toBeNull()
  })

  it('says that a swap failed, not that the search was stopped', async () => {
    setup({ stopped: true, ended: { work: 'swap', how: 'failed' } })
    renderAt(PAGE)
    expect(await screen.findByText(/The song swap did not work\. The list you had is gone/)).toBeInTheDocument()
    expect(screen.queryByText(/was stopped/)).toBeNull()
  })
})

const APPROVED = { state: 'approved', job_id: 'c1111111-1111-4111-8111-111111111111', revision_id: LIST_ID, content_hash: HASH, expires_at: null }

describe('a song search for a new sketch, while the newest stored list is an approved one of an older sketch', () => {
  it('is a song search with its ride and Stop, and shows no song of that list', async () => {
    setup({ songs: APPROVED, routes: { [`GET ${LIST_PATH}`]: listBody({ status: 'approved' }) } })
    renderAt(PAGE)
    expect(await screen.findByText('2 of 11 songs ready')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop finding songs' })).toBeEnabled()
    expect(screen.queryByText(/Creating your playlist/)).toBeNull()
    expect(screen.getByText('Rough: songs not in yet')).toBeInTheDocument()
    expect(region().queryByText(/Rolling/)).toBeNull()
  })

  it('offers a new search once it was stopped', async () => {
    setup({ songs: APPROVED, stopped: true, routes: { [`GET ${LIST_PATH}`]: listBody({ status: 'approved' }) } })
    renderAt(PAGE)
    expect(await screen.findByRole('button', { name: 'Find songs again' })).toBeInTheDocument()
    expect(screen.getByText(/The song search was stopped/)).toBeInTheDocument()
  })
})

const CANCEL = `/api/jobs/${JOB_ID}/cancel`
const JOB = `/api/jobs/${JOB_ID}`
const never = () => new Promise<Response>(() => undefined)
const stopButton = () => screen.findByRole('button', { name: 'Stop finding songs' })
const RUNNING = jobBody('running', { kind: 'design_with_songs' })
const WAITS = jobBody('waiting_for_approval', { kind: 'design_with_songs', approval_revision_id: LIST_ID })

/** The class whose list has just become ready: every read of it after the first says so. */
function readyLater() {
  let ready = false
  const running = { id: JOB_ID, kind: 'design_with_songs', state: 'running' }
  const cls = () =>
    classBody({
      sport: 'cycling',
      composer: true,
      open_job_id: JOB_ID,
      open_job: { ...running, state: ready ? 'waiting_for_approval' : 'running' },
      fill_songs: { sketch_revision_id: REV1, attempt: 1, failure: null, ended: null },
      ...(ready ? { songs: { state: 'waiting', job_id: JOB_ID, revision_id: LIST_ID, content_hash: HASH, expires_at: null } } : {}),
    })
  return {
    cls,
    job: () => json(ready ? WAITS : RUNNING),
    become: () => {
      ready = true
    },
  }
}

describe('Stop never costs a finished list (#1665)', () => {
  it('is off once the job waits, however long the class takes to be read again', async () => {
    let reads = 0
    const api = setup({
      routes: {
        [`GET ${CLASS_PATH}`]: () => {
          reads += 1
          return reads > 1 ? never() : readyLater().cls()
        },
        [`GET ${JOB}`]: WAITS,
      },
    })
    renderAt(PAGE)
    await waitFor(() => {
      expect(reads).toBeGreaterThan(1)
    })
    const stop = await stopButton()
    expect(stop).toBeDisabled()
    fireEvent.click(stop)
    expect(api.to('POST', CANCEL)).toHaveLength(0)
  })

  it('is off from the event that says so, before the job has been read again', async () => {
    let reads = 0
    const api = setup({
      events: [...EVENTS, [5, 'waiting_for_approval', {}]],
      routes: {
        [`GET ${JOB}`]: () => {
          reads += 1
          return reads > 1 ? never() : json(RUNNING)
        },
      },
    })
    renderAt(PAGE)
    await screen.findByText('2 of 11 songs ready')
    const stop = await stopButton()
    await waitFor(() => {
      expect(stop).toBeDisabled()
    })
    fireEvent.click(stop)
    expect(api.to('POST', CANCEL)).toHaveLength(0)
  })

  it('sends one stop for two presses, and is off until the answer', async () => {
    let answer: (value: Response) => void = () => undefined
    const api = setup({ routes: { [`POST ${CANCEL}`]: () => new Promise<Response>((resolve) => { answer = resolve }) } })
    renderAt(PAGE)
    await screen.findByText('2 of 11 songs ready')
    const stop = await stopButton()
    act(() => {
      stop.click()
      stop.click()
    })
    await waitFor(() => {
      expect(api.to('POST', CANCEL)).toHaveLength(1)
    })
    expect(stop).toBeDisabled()
    act(() => {
      answer(json({ ...RUNNING, cancel_requested: true }))
    })
    expect(await screen.findByText('Stopping. This takes a moment.')).toBeInTheDocument()
    expect(stop).toBeDisabled()
    expect(api.to('POST', CANCEL)).toHaveLength(1)
  })

  it('shows the list, and no error, when it became ready while the stop was on its way', async () => {
    const list = readyLater()
    const api = setup({
      routes: {
        [`GET ${CLASS_PATH}`]: list.cls,
        [`GET ${JOB}`]: list.job,
        [`GET ${JOB}/events`]: openStream, // silent: only the stop's own reading can tell
        [`GET ${LIST_PATH}`]: listBody(),
        [`POST ${CANCEL}`]: () => {
          list.become()
          return reason(409, 'not_working')
        },
      },
    })
    renderAt(PAGE)
    await waitFor(async () => {
      expect(await stopButton()).toBeEnabled()
    })
    const slider = screen.getByRole('slider')
    slider.focus()
    fireEvent.keyDown(slider, { key: 'End' })
    const place = (slider as HTMLInputElement).value
    expect(place).not.toBe('0')
    fireEvent.click(await stopButton())
    expect(await screen.findByText('Ready to approve')).toBeInTheDocument()
    // The same ride, at the same place: only the search's own slots and status are gone.
    expect(screen.getByRole('slider')).toBe(slider)
    expect(slider).toHaveValue(place)
    expect(await within(region().getByTestId('segment-list')).findByText(/Rolling/)).toBeInTheDocument()
    expect(screen.queryByTestId('running-ride')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(api.to('POST', CANCEL)).toHaveLength(1)
  })

  it('reads the job after a lost answer: a list that is ready is shown, and nothing more is sent', async () => {
    const list = readyLater()
    const api = setup({
      routes: {
        [`GET ${CLASS_PATH}`]: list.cls,
        [`GET ${JOB}`]: list.job,
        [`GET ${JOB}/events`]: openStream, // silent: only the stop's own reading can tell
        [`GET ${LIST_PATH}`]: listBody(),
        [`POST ${CANCEL}`]: () => {
          list.become()
          return Promise.reject(new TypeError('Failed to fetch'))
        },
      },
    })
    renderAt(PAGE)
    await waitFor(async () => {
      expect(await stopButton()).toBeEnabled()
    })
    fireEvent.click(await stopButton())
    expect(await screen.findByText('Ready to approve')).toBeInTheDocument()
    expect(api.to('POST', CANCEL)).toHaveLength(1)
  })

  it('says that a lost stop did not take when the work goes on, and lets it be sent again', async () => {
    let sent = 0
    setup({
      routes: {
        [`POST ${CANCEL}`]: () => {
          sent += 1
          return sent === 1 ? Promise.reject(new TypeError('Failed to fetch')) : json({ ...RUNNING, cancel_requested: true })
        },
      },
    })
    renderAt(PAGE)
    await screen.findByText('2 of 11 songs ready')
    fireEvent.click(await stopButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('the work is still going on')
    const stop = await stopButton()
    expect(stop).toBeEnabled()
    fireEvent.click(stop)
    expect(await screen.findByText('Stopping. This takes a moment.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers only a new check while neither the stop nor the job is answered', async () => {
    let lost = false
    const api = setup({
      routes: {
        [`GET ${JOB}`]: () => (lost ? Promise.reject(new TypeError('Failed to fetch')) : json(RUNNING)),
        [`POST ${CANCEL}`]: () => {
          lost = true
          return Promise.reject(new TypeError('Failed to fetch'))
        },
      },
    })
    renderAt(PAGE)
    await screen.findByText('2 of 11 songs ready')
    fireEvent.click(await stopButton())
    expect(await screen.findByText(/we cannot tell whether the work is stopping/)).toBeInTheDocument()
    expect(await stopButton()).toBeDisabled()
    lost = false
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await stopButton()).toBeEnabled()
    expect(api.to('POST', CANCEL)).toHaveLength(1)
  })
})
