import { describe, expect, it } from 'vitest'
import { NO_COMPOSER_STATE, type FillState } from '../api/composerState'
import { inPhaseTwo, rideJob } from './songRide_policy'

describe('which running jobs the status draws as a ride', () => {
  it.each<[string, boolean, string | null, ReturnType<typeof rideJob>]>([
    ['design_draft', false, null, 'sketch'],
    ['design_draft', false, 'sketch', null],
    ['design_with_songs', false, 'sketch', 'songs'],
    ['revise_songs', false, 'sketch', 'songs'],
    ['design_with_songs', true, 'sketch', null],
    ['revise_draft', false, 'sketch', null],
    ['interpret_request', false, null, null],
    ['save_workout', false, 'design_with_songs', null],
    ['update_workout', false, 'design_with_songs', null],
  ])('%s, approved %s, on %s: %s', (kind, approved, origin, expected) => {
    expect(rideJob(kind, approved, origin)).toBe(expected)
  })
})

describe('whether a song job works on an approved list', () => {
  const fill: FillState = { sketchRevisionId: 'sketch', attempt: 0, failure: null, ended: null }
  const says = (state: string, over: { job?: string; kind?: string; fill?: FillState | null } = {}) =>
    inPhaseTwo({
      currentRevisionId: 'sketch',
      openJob: { id: over.job ?? 'approved-job', kind: over.kind ?? 'design_with_songs', state: 'running' },
      songs: { state, jobId: 'approved-job', revisionId: 'l', contentHash: 'h', expiresAt: null },
      composer: { ...NO_COMPOSER_STATE, fill: over.fill === undefined ? fill : over.fill },
    })

  it('is the job of the approved list, or the one that creates the playlist again', () => {
    expect(says('approved')).toBe(true)
    expect(says('approved', { job: 'again', fill: { ...fill, failure: 'cancelled' } })).toBe(true)
  })

  it('is not a search for another sketch, although the newest stored list is approved', () => {
    expect(says('approved', { job: 'search' })).toBe(false)
  })

  it('is as before where the class cannot tell', () => {
    expect(says('approved', { job: 'other', fill: null })).toBe(true)
    expect(says('approved', { job: 'other', fill: { ...fill, sketchRevisionId: 'older' } })).toBe(true)
    expect(says('waiting')).toBe(false)
    expect(says('none', { job: 'search' })).toBe(false)
  })
})
