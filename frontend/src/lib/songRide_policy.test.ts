import { describe, expect, it } from 'vitest'
import { rideJob } from './songRide_policy'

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
