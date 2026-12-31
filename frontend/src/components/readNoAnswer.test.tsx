import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../api/classes'
import { ANSWER_TIMEOUT_MS, PROVIDER_READ_TIMEOUT_MS } from '../api/deadline'
import type { Job } from '../api/jobs'
import type { SwedebeatMatch } from '../api/swedebeatMatch'
import { App } from '../App'
import { GuardProvider } from '../auth/GuardProvider'
import { ReauthPrompt } from '../auth/GuardPrompts'
import { SessionProvider } from '../auth/SessionContext'
import { PricingPlans } from './plans/PricingPlans'
import { ProviderEmailPage } from '../pages/ProviderEmailPage'
import { RouterProvider } from '../router/Router'
import { CLASS_PATH, REV1, classRoutes } from '../test/classFixtures'
import { SIGNED_IN, fakeApi, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, REVISION_ID } from '../test/jobFixtures'
import { installPasskeys, uninstallPasskeys } from '../test/passkeyMock'
import { ConnectionsList } from './account/connections/ConnectionsList'
import { PlayerRow } from './account/connections/PlayerRow'
import { SpotifyRow } from './account/connections/SpotifyRow'
import { Devices } from './account/Devices'
import { EmailPreferences } from './account/EmailPreferences'
import { Passkeys } from './account/Passkeys'
import { PlayerConsent } from './account/PlayerConsent'
import { SecurityActivity } from './account/SecurityActivity'
import { SignInMethods } from './account/SignInMethods'
import { SpotifyConnection } from './account/Spotify'
import { ReadingPlaylistPicker } from './classes/ReadingPlaylistPicker'
import { UncertainWrite } from './classes/UncertainWrite'
import { PlanOffers } from './plans/PlanOffers'
import { UncertainPlayer } from './player/UncertainPlayer'
import { ChangeSongs } from './songs/ChangeSongs'
import { SongEnded } from './songs/SongEnded'
import { StudioPanel } from './studio/StudioPanel'
import { StudioSongs } from './studio/StudioSongs'
import { useStudioTimeline } from './studio/useStudioTimeline'
import { NextStep } from './swedebeat/NextStep'
import { SwedebeatSection } from './swedebeat/SwedebeatSection'

// Every read on opening, with no answer and with a failed one (#1649): the page says which, offers a
// retry and reads again only when the user asks.

const NO_ANSWER = 'We stopped waiting for the server. It is safe to try again.'
const FAILED = 'This could not be loaded.'

const summary = {
  id: CLASS_ID,
  title: 'Class',
  soundless: false,
  songs: { state: 'approved', revisionId: REVISION_ID, jobId: JOB_ID },
  currentRevisionId: REVISION_ID,
  openJob: null,
  playlist: null,
  swedebeatOn: true,
  swedebeatMatch: { revisionId: REVISION_ID, approved: false },
  studio: true,
} as unknown as ClassSummary

const songJob = {
  id: JOB_ID,
  kind: 'song_pick',
  state: 'failed',
  classId: CLASS_ID,
  errorCategory: 'uncertain_write',
  approvalRevisionId: REVISION_ID,
  approvedAt: null,
} as unknown as Job

const nothing = () => undefined

const PICKER_HANDOFF = {
  state: 'open',
  verdict: 'too_short',
  mix_id: null,
  candidates: [],
  missing_positions: [],
  analysed_sec: null,
  expected_low_sec: null,
  expected_high_sec: null,
  expires_at: '2030-01-01T00:00:00Z',
  checked_at: '2026-01-01T00:00:00Z',
}

function Timeline() {
  const view = useStudioTimeline(CLASS_ID, REVISION_ID, true, true)
  return <StudioPanel summary={summary} view={view} studioList={false} />
}

interface Case {
  name: string
  path: string
  ui: () => ReactNode
  /** What it says when the read failed, instead of the generic line. */
  failed?: string
  routes?: Record<string, Handler | object>
  session?: object
  passkeys?: boolean
  ms?: number
}

const HANDOFF = `${CLASS_PATH}/swedebeat-handoff`

const CASES: Case[] = [
  { name: 'sign-in methods', path: '/api/auth/identities', ui: () => <SignInMethods /> },
  { name: 'confirm it is you: ways', path: '/api/auth/identities', ui: () => <ReauthPrompt asked={{ text: 'export.button' }} onDone={nothing} /> },
  {
    name: 'confirm it is you: passkeys',
    path: '/api/auth/passkeys',
    ui: () => <ReauthPrompt asked={{ text: 'export.button' }} onDone={nothing} />,
    routes: { 'GET /api/auth/identities': { identities: [], has_password: false, available: [] } },
    session: { ...SIGNED_IN, passkeys: true },
    passkeys: true,
  },
  { name: 'passkeys card', path: '/api/auth/passkeys', ui: () => <Passkeys />, passkeys: true, session: { ...SIGNED_IN, passkeys: true } },
  { name: 'devices', path: '/api/auth/sessions', ui: () => <Devices busy={false} onSignOutEverywhere={nothing} />, failed: 'The devices could not be loaded.' },
  { name: 'security activity', path: '/api/auth/events', ui: () => <SecurityActivity />, failed: 'The security activity could not be loaded.' },
  { name: 'player consent', path: '/api/auth/player-consent', ui: () => <PlayerConsent /> },
  { name: 'mail preferences', path: '/api/mail/preferences', ui: () => <EmailPreferences /> },
  { name: 'Spotify dialog', path: '/api/connections/spotify', ui: () => <SpotifyConnection />, failed: 'The Spotify connection could not be loaded.' },
  { name: 'connections list', path: '/api/connections', ui: () => <ConnectionsList />, failed: 'The connections could not be loaded.' },
  { name: 'Spotify row', path: '/api/connections/spotify', ui: () => <ul><SpotifyRow /></ul> },
  { name: 'player row', path: '/api/connections/player', ui: () => <ul><PlayerRow /></ul> },
  { name: 'pending provider sign-up', path: '/api/auth/oauth/pending', ui: () => <ProviderEmailPage /> },
  { name: 'plan options: catalogue', path: '/api/plans', ui: () => <PlanOffers plan={{ id: 'free' } as never} onChanged={nothing} />, failed: 'The plan options could not be loaded.' },
  { name: 'plan options: billing', path: '/api/account/billing', ui: () => <PlanOffers plan={{ id: 'free' } as never} onChanged={nothing} />, failed: 'The plan options could not be loaded.' },
  { name: 'songs to change', path: `${CLASS_PATH}/revisions/${REVISION_ID}`, ui: () => <ChangeSongs summary={summary} />, failed: 'The songs could not be loaded.' },
  { name: 'writes left by a song job', path: `/api/external-operations?job_id=${JOB_ID}`, ui: () => <SongEnded job={songJob} />, failed: 'What is left to decide could not be loaded.' },
  { name: 'Swedebeat match', path: `${CLASS_PATH}/revisions/${REVISION_ID}`, ui: () => <SwedebeatSection summary={summary} onReload={nothing} />, failed: 'The Swedebeat match could not be loaded.' },
  {
    name: 'Swedebeat next step',
    path: HANDOFF,
    ui: () => <NextStep summary={summary} match={{ songs: [], swedebeatSec: 600 } as unknown as SwedebeatMatch} onReload={nothing} />,
  },
  {
    name: 'Swedebeat mixes',
    path: '/api/music/swedebeat-mixes',
    ui: () => <NextStep summary={summary} match={{ songs: [], swedebeatSec: 600 } as unknown as SwedebeatMatch} onReload={nothing} />,
    routes: { [`GET ${HANDOFF}`]: PICKER_HANDOFF },
    failed: 'Your Swedebeat mixes could not be loaded from MOWL. Check again later.',
    ms: PROVIDER_READ_TIMEOUT_MS,
  },
  { name: 'studio timeline', path: `${CLASS_PATH}/timeline`, ui: () => <Timeline />, failed: 'The timeline could not be loaded.' },
  { name: 'studio songs', path: `${CLASS_PATH}/studio-songs/${REVISION_ID}`, ui: () => <StudioSongs job={{ ...songJob, kind: 'studio_songs', state: 'waiting_for_approval' }} />, failed: 'The songs could not be loaded.' },
  { name: 'undecided writes of a class', path: '/api/external-operations', ui: () => <UncertainWrite classId={CLASS_ID} version={0} onDecided={nothing} onChanged={nothing} />, failed: 'What is left to decide for this class could not be loaded.' },
  { name: 'undecided player writes', path: '/api/external-operations', ui: () => <UncertainPlayer keep={() => true} version={0} onDecided={nothing} onChanged={nothing} />, failed: 'What is left to decide for this class could not be loaded.' },
  { name: 'playlists of a reading', path: '/api/music/mowl-playlists', ui: () => <ReadingPlaylistPicker tags={{ playlists: [], noMusic: false } as never} onChange={nothing} />, ms: PROVIDER_READ_TIMEOUT_MS },
]

const PAGE_CASES: { name: string; url: string; path: string; failed: string; routes?: Record<string, object>; session?: object }[] = [
  { name: 'the made playlists on Music', url: '/en/music', path: '/api/music/class-playlists', failed: 'Your playlists could not be loaded.', session: SIGNED_IN },
  { name: 'the provider buttons on sign-in', url: '/en/signin', path: '/api/auth/oauth/providers', failed: 'The other ways to sign in could not be loaded.' },
  { name: 'the shown version of a class', url: `/en/classes/${CLASS_ID}`, path: `${CLASS_PATH}/revisions/${REV1}`, failed: 'This version could not be loaded.', session: SIGNED_IN, routes: classRoutes() },
]

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const never: Handler = () => new Promise(() => undefined)

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  uninstallPasskeys()
})

async function show(item: Case, answer: Handler) {
  if (item.passkeys) installPasskeys()
  const api = fakeApi({
    'GET /api/auth/session': item.session ?? SIGNED_IN,
    ...item.routes,
    [`GET ${item.path}`]: answer,
  })
  render(
    <SessionProvider>
      <RouterProvider initialLocation={{ pathname: '/en/account', search: '' }}>
        <GuardProvider>{item.ui()}</GuardProvider>
      </RouterProvider>
    </SessionProvider>,
  )
  await pass(0)
  return api
}

/** "Try again" reads once more, keeps its place and the focus while it does, and only when pressed. */
async function retried(api: ReturnType<typeof fakeApi>, path: string) {
  const reads = api.to('GET', path).length
  await pass(5 * PROVIDER_READ_TIMEOUT_MS)
  expect(api.to('GET', path)).toHaveLength(reads)
  const button = screen.getByRole('button', { name: 'Try again' })
  button.focus()
  fireEvent.click(button)
  fireEvent.click(button)
  await pass(0)
  expect(api.to('GET', path)).toHaveLength(reads + 1)
  return button
}

describe.each(CASES)('$name', (item) => {
  const ms = item.ms ?? ANSWER_TIMEOUT_MS

  it('with no answer says so at the deadline, and reads again on request', async () => {
    const api = await show(item, never)
    await pass(ms - 1000)
    expect(screen.queryByText(NO_ANSWER)).toBeNull()
    await pass(1000)
    expect(screen.getByRole('alert')).toHaveTextContent(NO_ANSWER)
    const button = await retried(api, item.path)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(document.activeElement).toBe(button)
    expect(screen.queryByText(NO_ANSWER)).toBeNull()
    await pass(ms)
    expect(screen.getByRole('alert')).toHaveTextContent(NO_ANSWER)
  })

  it('when the read fails says so, with the retry', async () => {
    const api = await show(item, () => reason(500, 'internal'))
    expect(screen.getByRole('alert')).toHaveTextContent(item.failed ?? FAILED)
    await retried(api, item.path)
    expect(screen.getByRole('alert')).toHaveTextContent(item.failed ?? FAILED)
  })
})

describe.each(PAGE_CASES)('$name', (item) => {
  async function open(answer: Handler) {
    const api = fakeApi({
      ...(item.session ? { 'GET /api/auth/session': item.session } : {}),
      ...item.routes,
      [`GET ${item.path}`]: answer,
    })
    window.history.replaceState(null, '', item.url)
    render(<App />)
    await act(async () => {
      await vi.dynamicImportSettled()
    })
    await pass(10)
    return api
  }

  it('with no answer says so and reads again on request', async () => {
    const api = await open(never)
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    await retried(api, item.path)
  })

  it('when the read fails says so', async () => {
    const api = await open(() => reason(500, 'internal'))
    expect(screen.getByText(item.failed)).toBeInTheDocument()
    await retried(api, item.path)
  })
})

describe('a public page', () => {
  it('keeps its words when the plan numbers get no answer', async () => {
    fakeApi({ 'GET /api/plans': never })
    render(<PricingPlans />)
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(0)
    expect(screen.queryByText('Loading')).toBeNull()
  })
})

describe('the passkeys card for someone who is not offered passkeys', () => {
  it('shows nothing when its read brings nothing', async () => {
    await show({ name: 'not offered', path: '/api/auth/passkeys', ui: () => <Passkeys />, passkeys: true }, () => reason(500, 'internal'))
    expect(screen.queryByTestId('read-failed')).toBeNull()
  })
})
