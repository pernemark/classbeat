import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CLASS_PATH, CONTENT, MOWL_CONNECTION, REV1, classBody, message, revisionBody, summaryBody } from '../test/classFixtures'
import { fakeApi, json } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, SESSION_ROUTES, jobBody, openStream, sse } from '../test/jobFixtures'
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
}

/** A composer class with a job running: a song search on its sketch, or the first sketch itself. */
function setup({ events = EVENTS, version = true, kind = 'design_with_songs', stopped = false }: Over = {}) {
  let sent = false
  return fakeApi({
    ...SESSION_ROUTES,
    'GET /api/connections': { connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }], composer_flow: true },
    [`GET ${CLASS_PATH}`]: () =>
      classBody({
        sport: 'cycling',
        composer: true,
        ...(stopped ? {} : { open_job_id: JOB_ID, open_job: { id: JOB_ID, kind, state: 'running' } }),
        ...(version ? { fill_songs: { sketch_revision_id: REV1, attempt: 1, failure: stopped ? 'cancelled' : null } } : { current_revision_id: null, current_revision_number: null, revision_count: 0 }),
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
    // The class's length is read out once, from the state line.
    expect(screen.getByTestId('ride-length')).toHaveAttribute('aria-hidden', 'true')
    expect(region().getAllByText(screen.getByTestId('ride-length').textContent)[0]).not.toHaveAttribute('aria-hidden')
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
    expect(await screen.findByText('Stopping. This takes a moment.')).toBeInTheDocument()
  })

  it('says one thing about the version that does not exist yet, on a first sketch', async () => {
    setup({ version: false, kind: 'design_draft', events: [[1, 'claimed', { attempt: 1 }]] })
    renderAt(PAGE)
    expect(await screen.findByTestId('running-ride')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop designing' })).toBeInTheDocument()
    expect(screen.getAllByText('The class has no version to change yet.')).toHaveLength(1)
    expect(screen.queryByText('No version to save yet.')).toBeNull()
    expect(screen.queryByText('Wait for the running task to finish first.')).toBeNull()
  })

  it('says after a stop what is kept, and brings back what stands above the ride', async () => {
    setup({ stopped: true })
    renderAt(PAGE)
    expect(await screen.findByText('The song search was stopped. The ride is kept, and nothing was used up.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Find songs again' })).toBeInTheDocument()
    expect(screen.getByTestId('save-area')).toBeInTheDocument()
    expect(screen.queryByTestId('running-ride')).toBeNull()
  })
})
