import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { keepWords } from '../lib/waitingWords'
import { CLASS_PATH, CONTENT, MOWL_CONNECTION, REV1, classBody, classRoutes, message, revisionBody, summaryBody } from '../test/classFixtures'
import { fakeApi, json, reason } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, SESSION_ROUTES, jobBody } from '../test/jobFixtures'
import { renderAt } from '../test/render'
import { SPOTIFY_ID, SPOTIFY_STATUS_OK } from '../test/songFixtures'

// #1664 (ADR 0043 section 6): the class comes before MOWL. The API is faked: nothing real is reached.

const PAGE = `/classes/${CLASS_ID}`
const FILL = `${CLASS_PATH}/fill-songs`
const DESIGN = `${CLASS_PATH}/design-from-interpretation`
const WORDS = '30 minutes, two climbs, hard'
const ON = { status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }
const MOWL = { id: MOWL_CONNECTION, provider: 'mowl', ...ON }
const SPOTIFY = { id: SPOTIFY_ID, provider: 'spotify', ...ON }
const DECIDED = { state: 'decided', choice: 'request', playlists: 0 }

interface World {
  mowl: false | 'connected' | 'needs_reconnect'
  spotify?: boolean
  /** The server's answer to whether this user may start without MOWL. */
  allowed?: boolean
  composer?: boolean
  /** MOWL refuses the sign-in. */
  badPassword?: boolean
}

function connections(world: World) {
  return {
    'GET /api/connections': () =>
      json({
        connections: [
          ...(world.mowl === false ? [] : [{ ...MOWL, status: world.mowl }]),
          ...(world.spotify === false ? [] : [SPOTIFY]),
        ],
        composer_flow: world.composer ?? true,
        sketch_without_mowl: world.allowed ?? true,
      }),
    'GET /api/connections/spotify': () => json({ ...SPOTIFY_STATUS_OK, status: world.spotify === false ? 'not_connected' : 'connected' }),
    'GET /api/music/mowl-playlists': () => (world.mowl === 'connected' ? json({ playlists: [] }) : reason(409, 'not_connected')),
    'POST /api/connections/mowl': () => {
      if (world.badPassword === true) return reason(400, 'invalid_credentials')
      world.mowl = 'connected'
      return json(MOWL)
    },
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
const connectButton = () => screen.findByRole('button', { name: 'Connect MOWL' })

async function signInToMowl() {
  fireEvent.click(await connectButton())
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/email/i), { target: { value: 'me@example.com' } })
  fireEvent.change(within(dialog).getByLabelText(/password/i), { target: { value: 'secret' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Connect MOWL' }))
  return dialog
}

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('the start page with no MOWL connection', () => {
  const start = (world: World) =>
    fakeApi({
      ...SESSION_ROUTES,
      ...connections(world),
      'POST /api/jobs': () => json(jobBody('queued', { kind: 'interpret_request' }), 201),
    })

  it('opens with the words waiting, reads no playlist, and sends the request without a connection', async () => {
    keepWords(WORDS)
    const api = start({ mowl: false, spotify: false })
    renderAt('/classes/new')
    expect(await screen.findByLabelText('Describe your class')).toHaveValue(WORDS)
    expect(screen.getByText('You connect MOWL and Spotify later, for the songs.')).toBeInTheDocument()
    expect(screen.queryByText(/Your music comes from MOWL/)).toBeNull()
    expect(api.to('GET', '/api/music/mowl-playlists')).toHaveLength(0)
    expect(api.to('POST', '/api/jobs')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }))
    await waitFor(() => {
      expect(api.to('POST', '/api/jobs')).toHaveLength(1)
    })
    expect(api.to('POST', '/api/jobs')[0]?.body).toEqual({ kind: 'interpret_request', input: { request: WORDS } })
  })

  it('asks a runner with nothing connected for nothing before the reading, and says when it will', async () => {
    const api = start({ mowl: false, spotify: false })
    renderAt('/classes/new')
    fireEvent.change(await screen.findByLabelText('Describe your class'), { target: { value: 'a 30 minute run with hills' } })
    expect(await screen.findByText('You connect MOWL and Spotify later, for the design.')).toBeInTheDocument()
    expect(screen.queryByTestId('spotify-prompt')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }))
    await waitFor(() => {
      expect(api.to('POST', '/api/jobs')).toHaveLength(1)
    })
    expect(api.to('POST', '/api/jobs')[0]?.body).toEqual({ kind: 'interpret_request', input: { request: 'a 30 minute run with hills' } })
  })

  it.each<[string, World]>([
    ['the server does not allow it', { mowl: false, allowed: false }],
    ['the composer is not available', { mowl: false, composer: false }],
    ['the connection must be made again', { mowl: 'needs_reconnect' }],
  ])('asks for MOWL first, as before, when %s, and keeps the words', async (_, world) => {
    keepWords(WORDS)
    start(world)
    renderAt('/classes/new')
    expect(await screen.findByRole('link', { name: /Connect MOWL/ })).toBeInTheDocument()
    expect(screen.queryByLabelText('Describe your class')).toBeNull()
    expect(window.localStorage.getItem('classbeat.words')).not.toBeNull()
  })

  it('says nothing about it to a user with MOWL', async () => {
    start({ mowl: 'connected' })
    renderAt('/classes/new')
    await screen.findByLabelText('Describe your class')
    expect(screen.queryByText(/You connect/)).toBeNull()
  })
})

describe('the sketch of a class begun without MOWL', () => {
  function sketchRoutes(world: World, over: { begun?: boolean; decision?: object } = {}) {
    return {
      ...SESSION_ROUTES,
      ...connections(world),
      [`GET ${CLASS_PATH}`]: () =>
        classBody({ sport: 'cycling', composer: true, music_decision: over.decision ?? DECIDED, begun_without_mowl: over.begun ?? true }),
      [`GET ${CLASS_PATH}/revisions`]: { revisions: [summaryBody(REV1, 1, { origin: 'sketch' })] },
      [`GET ${CLASS_PATH}/messages`]: { messages: [message(1, 'user', WORDS, { job_id: JOB_ID, base_revision_id: null })] },
      [`GET ${CLASS_PATH}/revisions/${REV1}`]: revisionBody(REV1, 1, CONTENT, { origin: 'sketch', provenance: { origin: 'sketch' } }),
      [`GET ${CLASS_PATH}/interpretation`]: { interpret_job_id: JOB_ID, items: [], questions: [], pinned_songs: [] },
      [`GET ${CLASS_PATH}/pending-messages`]: { messages: [] },
      [`POST ${FILL}`]: { job_id: 'f1111111-1111-4111-8111-111111111111' },
    }
  }
  const sketch = (...given: Parameters<typeof sketchRoutes>) => fakeApi(sketchRoutes(...given))

  it('asks for MOWL with the reason, keeps the class and what is typed, and searches only on the press', async () => {
    const world: World = { mowl: false }
    const api = sketch(world)
    renderAt(PAGE)
    expect(await screen.findByText('Finding songs needs your MOWL account.')).toBeInTheDocument()
    expect(screen.getByTestId('class-step')).toContainElement(await connectButton())
    expect(screen.getAllByTestId('class-step')).toHaveLength(1)
    expect(within(screen.getByTestId('cw-chat')).queryByTestId('connect-mowl')).toBeNull() // no card in the chat as well
    expect(api.to('GET', '/api/music/mowl-playlists')).toHaveLength(0)
    const box = screen.getByRole<HTMLTextAreaElement>('textbox')
    fireEvent.change(box, { target: { value: 'A longer warm-up' } })
    const dialog = await signInToMowl()
    expect(dialog).toHaveTextContent('Your class waits here.')
    const find = await screen.findByRole('button', { name: 'Find songs' })
    await waitFor(() => {
      expect(find).toHaveFocus() // the same place, now what goes on
    })
    expect(window.location.pathname).toBe(`/en${PAGE}`)
    expect(screen.getByRole('textbox')).toHaveValue('A longer warm-up')
    await settle()
    expect(api.to('POST', FILL)).toHaveLength(0)
    fireEvent.click(find)
    await waitFor(() => {
      expect(api.to('POST', FILL)).toHaveLength(1)
    })
    expect(api.to('POST', FILL)[0]?.body).toEqual({ base_revision_id: REV1, press: true })
  })

  it('moves the focus once for the sign-in, and never out of the message box when a later job ends', async () => {
    const world: World = { mowl: false }
    let running = false
    const routes = sketchRoutes(world)
    const plain = routes[`GET ${CLASS_PATH}`] as () => object
    const job = { id: 'b1111111-1111-4111-8111-111111111111', kind: 'revise_draft', state: 'running' }
    const api = fakeApi({
      ...routes,
      [`GET ${CLASS_PATH}`]: () => (running ? { ...plain(), open_job: job, open_job_id: job.id } : plain()),
      [`POST ${CLASS_PATH}/pending-messages`]: () => {
        running = true
        return json({ message_id: 'm1', body: 'Shorter', status: 'submitted', reason: null, job_id: job.id, created_at: '2026-10-29T10:00:00Z' }, 201)
      },
      [`GET /api/jobs/${job.id}`]: () => jobBody(running ? 'running' : 'completed', { id: job.id, kind: 'revise_draft' }),
    })
    renderAt(PAGE)
    await signInToMowl()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Find songs' })).toHaveFocus()
    })
    const box = screen.getByRole('textbox')
    await userEvent.type(box, 'Shorter')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => {
      expect(screen.queryByTestId('class-step')).toBeNull()
    }, { timeout: 5000 })
    await userEvent.type(box, 'And a softer')
    expect(box).toHaveFocus()
    running = false
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Find songs' })).toBeInTheDocument()
    }, { timeout: 8000 })
    await settle()
    expect(box).toHaveFocus()
    await userEvent.keyboard(' finish')
    expect(box).toHaveValue('And a softer finish')
    expect(api.to('POST', FILL)).toHaveLength(0)
  }, 20_000)

  it('asks to connect again when the sign-in has expired, and never says that all is connected', async () => {
    const api = sketch({ mowl: 'needs_reconnect' })
    renderAt(PAGE)
    const step = await screen.findByTestId('class-step')
    expect(step).toHaveTextContent('Your MOWL sign-in has expired.')
    expect(within(step).getByRole('button', { name: 'Connect MOWL again' })).toBeInTheDocument()
    expect(screen.queryByText('Everything is connected.')).toBeNull()
    await settle()
    expect(api.to('POST', FILL)).toHaveLength(0)
  })

  it('says why a sign-in failed and stays where it was, for another try', async () => {
    const world: World = { mowl: false, badPassword: true }
    const api = sketch(world)
    renderAt(PAGE)
    const dialog = await signInToMowl()
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Connect MOWL' })).toHaveFocus()
    })
    expect(api.to('POST', FILL)).toHaveLength(0)
    world.badPassword = false
    await signInToMowl()
    expect(await screen.findByRole('button', { name: 'Find songs' })).toBeInTheDocument()
  })

  it('waits for the press after a reload too, with everything connected', async () => {
    const api = sketch({ mowl: 'connected' })
    const first = renderAt(PAGE)
    await screen.findByRole('button', { name: 'Find songs' })
    first.unmount()
    renderAt(PAGE)
    await screen.findByRole('button', { name: 'Find songs' })
    await settle()
    expect(api.to('POST', FILL)).toHaveLength(0)
  })

  it('asks for Spotify after MOWL, one thing at a time', async () => {
    const world: World = { mowl: false, spotify: false }
    sketch(world)
    renderAt(PAGE)
    await connectButton()
    expect(screen.queryByTestId('music-connect')).toBeNull()
    await signInToMowl()
    expect(await screen.findByTestId('music-connect')).toHaveTextContent('Connect Spotify')
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Connect Spotify' })).toHaveFocus() // the button that asked for MOWL is gone
    })
    expect(screen.queryByRole('button', { name: 'Find songs' })).toBeNull()
  })

  it('has no next step while a message waits or a job runs, and never two', async () => {
    const world: World = { mowl: false }
    fakeApi({ ...sketchRoutes(world), [`GET ${CLASS_PATH}/pending-messages`]: { messages: [{ message_id: 'm1', body: 'Shorter', status: 'pending', reason: null, job_id: null, created_at: '2026-10-29T10:00:00Z' }] }, [`POST ${CLASS_PATH}/pending-messages/m1/submit`]: () => reason(409, 'class_busy') })
    renderAt(PAGE)
    await screen.findByTestId('pending-message')
    await settle()
    expect(screen.queryByTestId('class-step')).toBeNull()
  })

  it('asks about the music first, and for MOWL only when the playlists are wanted', async () => {
    const api = sketch({ mowl: false }, { decision: { state: 'undecided', choice: null, playlists: 0 } })
    renderAt(PAGE)
    const question = await screen.findByTestId('music-question')
    expect(screen.queryByRole('button', { name: 'Connect MOWL' })).toBeNull()
    expect(screen.queryByText(/could not/i)).toBeNull() // nothing failed: there was nothing to read
    expect(within(question).getByRole('button', { name: 'Continue without music' })).toBeEnabled()
    fireEvent.click(within(question).getByRole('button', { name: 'Share playlists' }))
    expect(await within(question).findByText('You can choose your own playlists once MOWL is connected.')).toBeInTheDocument()
    expect(api.to('POST', FILL)).toHaveLength(0)
  })

  it('leaves a class begun with MOWL as it was: its search starts by itself', async () => {
    const api = sketch({ mowl: 'connected' }, { begun: false })
    renderAt(PAGE)
    await waitFor(() => {
      expect(api.to('POST', FILL)).toHaveLength(1)
    })
    expect(api.to('POST', FILL)[0]?.body).toEqual({ base_revision_id: REV1 })
  })
})

describe('a class whose design needs MOWL', () => {
  const NO_VERSION = { current_revision_id: null, current_revision_number: null, revision_count: 0 }
  const reading = (extra: object = {}) => ({ interpret_job_id: JOB_ID, refusal: null, design_job: null, items: [], ...extra })
  function unread(world: World, interpretation: object = reading()) {
    return fakeApi({
      ...SESSION_ROUTES,
      ...classRoutes({ cls: NO_VERSION, revisions: [] }),
      ...connections(world),
      [`GET ${CLASS_PATH}/interpretation`]: interpretation,
      [`POST ${DESIGN}`]: () => (world.mowl === 'connected' ? json({ job_id: JOB_ID }, 201) : reason(409, 'needs_mowl')),
    })
  }

  it('asks after the confirmation, and goes on with that reading only on a press', async () => {
    const api = unread({ mowl: false })
    renderAt(PAGE)
    fireEvent.click(await screen.findByRole('button', { name: 'Design this class' }))
    expect(await screen.findByText(/^Designing this class needs your MOWL account/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /read the request again/i })).toBeNull() // no new class
    await signInToMowl()
    const go = await screen.findByRole('button', { name: 'Design this class' })
    expect(screen.getByText('MOWL is connected.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('connect-mowl')).toHaveFocus()
    })
    await settle()
    expect(api.to('POST', DESIGN)).toHaveLength(1)
    fireEvent.click(go)
    await waitFor(() => {
      expect(api.to('POST', DESIGN).length).toBeGreaterThan(1)
    })
    expect(api.to('POST', DESIGN)[1]?.body).toEqual({ interpret_job_id: JOB_ID, retry: true })
  })

  it('asks in the one next step on the composer page too, and goes on with the same reading on a press', async () => {
    const world: World = { mowl: false }
    const api = fakeApi({
      ...SESSION_ROUTES,
      ...classRoutes({ cls: { ...NO_VERSION, sport: 'running', composer: true }, revisions: [] }),
      ...connections(world),
      [`GET ${CLASS_PATH}/interpretation`]: reading(),
      [`GET ${CLASS_PATH}/pending-messages`]: { messages: [] },
      [`POST ${DESIGN}`]: () => (world.mowl === 'connected' ? json({ job_id: JOB_ID }, 201) : reason(409, 'needs_mowl')),
    })
    renderAt(PAGE)
    fireEvent.click(await screen.findByRole('button', { name: 'Design this class' }))
    const step = await screen.findByTestId('class-step')
    expect(step).toHaveTextContent('Designing this class needs your MOWL account.')
    expect(screen.queryByTestId('connect-mowl')).toBeNull()
    await signInToMowl()
    const go = await within(await screen.findByTestId('class-step')).findByRole('button', { name: 'Design this class' })
    await waitFor(() => {
      expect(go).toHaveFocus()
    })
    await settle()
    expect(api.to('POST', DESIGN)).toHaveLength(1)
    fireEvent.click(go)
    await waitFor(() => {
      expect(api.to('POST', DESIGN)).toHaveLength(2)
    })
    expect(api.to('POST', DESIGN)[1]?.body).toEqual({ interpret_job_id: JOB_ID })
  })

  it('then asks for Spotify there, and for nothing twice', async () => {
    const world: World = { mowl: 'connected', spotify: false }
    fakeApi({
      ...SESSION_ROUTES,
      ...classRoutes({ cls: { ...NO_VERSION, sport: 'running', composer: true, begun_without_mowl: true }, revisions: [] }),
      ...connections(world),
      [`GET ${CLASS_PATH}/interpretation`]: reading(),
      [`GET ${CLASS_PATH}/pending-messages`]: { messages: [] },
      [`POST ${DESIGN}`]: () => (world.spotify === true ? json({ job_id: JOB_ID }, 201) : reason(409, 'needs_spotify')),
    })
    renderAt(PAGE)
    fireEvent.click(await screen.findByRole('button', { name: 'Design this class' }))
    const step = await screen.findByTestId('class-step')
    expect(step).toHaveTextContent('Designing this class needs Spotify.')
    expect(within(step).getByRole('link', { name: 'Connect Spotify' })).toBeInTheDocument()
    expect(screen.queryByTestId('handoff-stopped')).toBeNull()
    world.spotify = true
    window.dispatchEvent(new Event('focus'))
    expect(await within(await screen.findByTestId('class-step')).findByRole('button', { name: 'Design this class' })).toBeInTheDocument()
    expect(screen.getByTestId('class-step')).toHaveTextContent('Everything is connected.')
  })

  it('keeps the focus by the playlists when MOWL is connected from the confirm screen', async () => {
    const music = { topic: 'music', code: 'which_music', options: ['my_playlists', 'no_music'], no_music_index: 1 }
    unread({ mowl: false }, reading({ questions: [music] }))
    renderAt(PAGE)
    fireEvent.click(await screen.findByRole('radio', { name: /playlists/i }))
    await connectButton()
    await signInToMowl()
    await screen.findByTestId('reading-playlists')
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body)
      expect(document.activeElement).toContainElement(screen.getByTestId('reading-playlists'))
    })
  })

  it('says that the playlists come with MOWL only when the server says the words name one', async () => {
    unread({ mowl: false }, reading({ playlists_need_mowl: true }))
    const first = renderAt(PAGE)
    expect(await screen.findByTestId('playlists-later')).toHaveTextContent('You can choose your own playlists once MOWL is connected.')
    first.unmount()
    unread({ mowl: false })
    renderAt(PAGE)
    await screen.findByRole('button', { name: 'Design this class' })
    expect(screen.queryByTestId('playlists-later')).toBeNull()
  })
})
