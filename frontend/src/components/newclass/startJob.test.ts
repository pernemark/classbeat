import { describe, expect, it, vi } from 'vitest'
import { SupersededError } from '../../api/deadline'
import { fakeApi, json, reason } from '../../test/fakeApi'
import { NEW_JOB } from '../../test/songFixtures'
import type { JobPlan } from './jobPlan'
import { startPlanned } from './startJob'

// The draft that is asked for instead of a pick the server refuses (`song_picking_off`): only by a press
// that still counts.

const plan = { kind: 'source', pick: { kind: 'pick' }, fallback: { kind: 'draft' } } as unknown as JobPlan
const KEY = 'k'.repeat(20)

function start(turn: () => void) {
  let calls = 0
  const api = fakeApi({
    'GET /api/auth/session': { authenticated: false, csrf_token: 'x' },
    'POST /api/jobs': () => (calls++ === 0 ? reason(409, 'song_picking_off') : json(NEW_JOB, 201)),
  })
  const onDraft = vi.fn()
  return { made: startPlanned(plan, KEY, () => undefined, turn, onDraft), onDraft, keys: () => api.to('POST', '/api/jobs').map((c) => c.headers.get('Idempotency-Key')) }
}

describe('a refused pick', () => {
  it('becomes the draft, with the same key', async () => {
    const { made, onDraft, keys } = start(() => undefined)
    expect(await made).toBe(NEW_JOB.id)
    expect(onDraft).toHaveBeenCalledOnce()
    expect(keys()).toEqual([KEY, KEY])
  })

  it('starts nothing more when a newer press took over', async () => {
    const { made, onDraft, keys } = start(() => { throw new SupersededError() })
    await expect(made).rejects.toBeInstanceOf(SupersededError)
    expect(onDraft).not.toHaveBeenCalled()
    expect(keys()).toEqual([KEY])
  })
})
