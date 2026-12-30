import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Job } from '../../api/jobs'
import { SessionProvider } from '../../auth/SessionContext'
import type { Progress } from '../../hooks/useJobProgress'
import { I18nProvider } from '../../i18n/I18n'
import { NO_MARKS } from '../../lib/songMarks_calc'
import { fakeApi } from '../../test/fakeApi'
import { RideShown } from '../ride/rideShown'
import { Designing } from './Designing'

// What the page says while a design runs (#1579): the elapsed time, about how long is left, each
// step's time, what the step is doing and that a step is slow. `design_draft` has two steps, music
// (typically 60 s) and design (typically 150 s).

const START = Date.parse('2026-11-28T10:00:00.000Z')
const at = (seconds: number) => START + seconds * 1000

const JOB: Job = {
  id: 'j1',
  kind: 'design_draft',
  state: 'running',
  stage: 'design',
  classId: 'c1',
  cancelRequested: false,
  errorCategory: null,
  errorMessage: null,
  sentence: null,
  approvalRevisionId: null,
  expiresAt: null,
  approvedAt: null,
}
const PROGRESS: Progress = {
  stage: 'design',
  toolCalls: 0,
  attempt: 1,
  retry: null,
  operation: null,
  cancelRequested: false,
  over: false,
  waitingForSlot: false,
  startedAt: at(0),
  stageStarts: [
    { stage: 'music', at: at(0) },
    { stage: 'design', at: at(52) },
  ],
  stageTools: {},
  songs: NO_MARKS,
}

/** The page `seconds` after the job was claimed. */
function show(seconds: number, progress: Partial<Progress> = {}, job: Partial<Job> = {}) {
  vi.setSystemTime(at(seconds))
  return render(
    <I18nProvider initial="en">
      <Designing job={{ ...JOB, ...job }} progress={{ ...PROGRESS, ...progress }} onJob={vi.fn()} embedded />
    </I18nProvider>,
    { wrapper: SessionProvider },
  )
}
const timing = () => screen.getByTestId('job-timing')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  fakeApi({})
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the timing line', () => {
  it('says the step, the time it has run and about how long is left', () => {
    show(82) // design has run 30 s of its typical 150 s: 120 s left
    expect(timing()).toHaveTextContent('Step 2 of 2')
    expect(timing()).toHaveTextContent('Running for 1:22')
    expect(timing()).toHaveTextContent('About 2 min left')
  })

  it('counts the steps still to come: in the first step, the rest of it and the next one', () => {
    show(20, { stage: 'music', stageStarts: [{ stage: 'music', at: at(0) }] }, { stage: 'music' }) // 40 + 150 = 190 s
    expect(timing()).toHaveTextContent('Step 1 of 2')
    expect(timing()).toHaveTextContent('About 3 min left')
  })

  it('says less than a minute when under a minute is left', () => {
    show(52 + 100) // 50 s left of the design step
    expect(timing()).toHaveTextContent('Less than a minute left')
  })

  it('says it takes longer than usual, with no figure, when the last step runs past its typical length', () => {
    show(52 + 200)
    expect(timing()).toHaveTextContent('Almost done, taking a little longer than usual')
    expect(timing()).not.toHaveTextContent('min left')
  })

  it('keeps the elapsed time at zero when the browser clock is behind the server', () => {
    show(-30)
    expect(timing()).toHaveTextContent('Running for 0:00')
  })

  it('shows no elapsed time before a worker claimed the job, and no estimate while it waits to start', () => {
    show(10, { startedAt: null, stage: null, stageStarts: [] }, { state: 'queued', stage: null })
    expect(timing()).not.toHaveTextContent('Running for')
    expect(timing()).not.toHaveTextContent('left')
  })
})

describe('the checklist', () => {
  it('shows how long each started step took, and how long the current one has run', () => {
    show(82)
    const steps = screen.getByRole('list', { name: 'Steps' })
    const [music, design] = within(steps).getAllByRole('listitem')
    expect(music).toHaveTextContent('0:52')
    expect(design).toHaveTextContent('0:30')
  })

  it('shows no time for a step that has not started', () => {
    show(20, { stage: 'music', stageStarts: [{ stage: 'music', at: at(0) }] }, { stage: 'music' })
    const [music, design] = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')
    expect(music).toHaveTextContent('0:20')
    expect(design).not.toHaveTextContent(/\d:\d\d/)
  })

  it('shows no time for a step whose server time is not known', () => {
    show(82, { stageStarts: [{ stage: 'music', at: null }, { stage: 'design', at: null }] })
    const steps = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')
    for (const step of steps) expect(step).not.toHaveTextContent(/\d:\d\d/)
  })
})

describe('what the step is doing', () => {
  it('says each kind of tool call the step made, with its count', () => {
    show(82, { toolCalls: 7, stageTools: { search_tracks: 3, preview_draft: 1, check_song_list: 2, unknown_tool: 9 } })
    const activity = screen.getByTestId('job-activity')
    expect(within(activity).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Searched Spotify 3 times',
      'Tried 2 song orders against your ride',
      'Checked 1 draft of the ride against the music',
    ])
    expect(screen.queryByText(/The designer has checked its draft/)).toBeNull()
  })

  it('says one call in the singular', () => {
    show(82, { toolCalls: 1, stageTools: { search_tracks: 1, check_pool: 1, get_music: 1 } })
    expect(screen.getByTestId('job-activity')).toHaveTextContent('Searched Spotify once')
    expect(screen.getByTestId('job-activity')).toHaveTextContent('Checked the candidate songs once')
    expect(screen.getByTestId('job-activity')).toHaveTextContent('Read the music map')
  })

  it('falls back to the draft-check count when no call names its tool', () => {
    show(82, { toolCalls: 3 })
    expect(screen.queryByTestId('job-activity')).toBeNull()
    expect(screen.getByText('The designer has checked its draft 3 times.')).toBeInTheDocument()
  })

  it('says nothing about activity before any call', () => {
    show(82)
    expect(screen.queryByTestId('job-activity')).toBeNull()
    expect(screen.queryByText(/The designer has checked/)).toBeNull()
  })
})

describe('a slow step', () => {
  it('says so once the step runs past its typical length, and that nothing is stuck', () => {
    show(52 + 151)
    expect(screen.getByText(/This step is taking longer than usual/)).toBeInTheDocument()
  })

  it('says nothing while the step is within its typical length', () => {
    show(52 + 150)
    expect(screen.queryByText(/taking longer than usual/)).toBeNull()
  })

  it('says nothing while the job is being stopped', () => {
    show(52 + 200, {}, { cancelRequested: true })
    expect(screen.queryByText(/This step is taking longer than usual/)).toBeNull()
    expect(screen.getByText('Stopping. This takes a moment.')).toBeInTheDocument()
  })
})

describe('the songs that are ready (#1665)', () => {
  const songs = {
    claim: 1,
    stage: 2,
    timed: [
      { seq: 3, position: 1, of: 8 },
      { seq: 4, position: 6, of: 8 },
    ],
  }
  const search = { kind: 'design_with_songs' }

  it('fills a slot for each and says how many of how many', () => {
    show(0, { stage: 'choose', songs }, search)
    expect(screen.getByTestId('songs-ready')).toHaveTextContent('2 of 8 songs ready')
    expect(screen.getByTestId('song-slots').children).toHaveLength(8)
    expect(screen.getByTestId('song-slots').querySelectorAll('[data-filled="true"]')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Stop finding songs' })).toBeInTheDocument()
  })

  it('shows none once the songs are approved, or for a job that picks no songs', () => {
    const approved = show(0, { stage: 'create', songs }, { ...search, approvedAt: '2026-11-28T10:00:00Z' })
    expect(screen.queryByTestId('song-slots')).toBeNull()
    expect(screen.queryByTestId('songs-ready')).toBeNull()
    approved.unmount()
    show(0, { songs })
    expect(screen.queryByTestId('song-slots')).toBeNull()
  })

  it('says that the count started again', () => {
    show(0, { stage: 'pool_search', songs: { ...songs, claim: 5 } }, search)
    expect(screen.getByTestId('progress')).toHaveTextContent('The work started again')
  })

  it('draws no ride of its own under the ride of the page, only the slots', () => {
    vi.setSystemTime(at(0))
    const { container } = render(
      <I18nProvider initial="en">
        <SessionProvider>
          <RideShown.Provider value>
            <Designing job={{ ...JOB, ...search }} progress={{ ...PROGRESS, stage: 'choose', songs }} onJob={vi.fn()} embedded />
          </RideShown.Provider>
        </SessionProvider>
      </I18nProvider>,
    )
    expect(container.querySelector('.ghost-bars')).toBeNull()
    expect(screen.getByTestId('song-slots')).toBeInTheDocument()
  })
})
