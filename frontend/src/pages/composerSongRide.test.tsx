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
}

/** A composer class with a job running: a song search on its sketch, or the first sketch itself. */
function setup({ events = EVENTS, version = true, kind = 'design_with_songs' }: Over = {}) {
  let sent = false
  return fakeApi({
    ...SESSION_ROUTES,
    'GET /api/connections': { connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }], composer_flow: true },
    [`GET ${CLASS_PATH}`]: () =>
      classBody({
        sport: 'cycling',
        composer: true,
        open_job_id: JOB_ID,
        open_job: { id: JOB_ID, kind, state: 'running' },
        ...(version ? { fill_songs: { sketch_revision_id: REV1, attempt: 1, failure: null } } : { current_revision_id: null, current_revision_number: null, revision_count: 0 }),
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

describe('a song search on the class page', () => {
  it('draws one ride with a mark for each song that is ready, and says how many', async () => {
    setup()
    renderAt(PAGE)
    expect(await screen.findByText('2 of 11 songs ready')).toBeInTheDocument()
    expect(screen.getAllByTestId('work-ride')).toHaveLength(1)
    const marks = [...screen.getByTestId('song-marks').children].map((mark) => mark.getAttribute('data-position'))
    expect(marks).toEqual(['2', '5'])
    // The working ride takes the chart's place; the parts stay.
    expect(region().queryByTestId('chart-card')).toBeNull()
    expect(document.querySelector('.profile-plot')).toBeNull()
    expect(region().getByTestId('segment-list')).toBeInTheDocument()
    expect(screen.getByText('Choosing the best songs for each part')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop designing' })).toBeEnabled()
    expect(screen.queryByText('Wait for the running task to finish first.')).toBeNull()
    expect(screen.queryByText('No version to save yet.')).toBeNull()
  })

  it('shows no marks and no count when the job tells of no song (an older worker)', async () => {
    setup({ events: EVENTS.slice(0, 2) })
    renderAt(PAGE)
    expect(await screen.findByText('Choosing the best songs for each part')).toBeInTheDocument()
    expect(screen.queryByTestId('song-marks')).toBeNull()
    expect(screen.queryByTestId('songs-ready')).toBeNull()
  })

  it('stops the job and says that it is stopping', async () => {
    const api = setup()
    renderAt(PAGE)
    await screen.findByText('2 of 11 songs ready')
    screen.getByRole('button', { name: 'Stop designing' }).click()
    await waitFor(() => {
      expect(api.to('POST', `/api/jobs/${JOB_ID}/cancel`)).toHaveLength(1)
    })
    expect(await screen.findByText('Stopping. This takes a moment.')).toBeInTheDocument()
  })

  it('says one thing about the version that does not exist yet, on a first sketch', async () => {
    setup({ version: false, kind: 'design_draft', events: [[1, 'claimed', { attempt: 1 }]] })
    renderAt(PAGE)
    expect(await screen.findByTestId('running-ride')).toBeInTheDocument()
    expect(screen.getAllByText('The class has no version to change yet.')).toHaveLength(1)
    expect(screen.queryByText('No version to save yet.')).toBeNull()
    expect(screen.queryByText('Wait for the running task to finish first.')).toBeNull()
  })
})
