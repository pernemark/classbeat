import { beforeEach, describe, expect, it } from 'vitest'
import { SupersededError } from '../../api/deadline'
import { EndedStartError } from '../../api/keyedStart'
import { decodeOutputStatus } from '../../api/studioOutputStates'
import { actionKey } from '../../lib/submittedInput'
import { fakeApi, json, reason } from '../../test/fakeApi'
import { firstThen } from '../../test/openApp'
import { approveOutputs } from './approveOutputs'

// An approval whose key is still that of an earlier press with a lost answer: the server returns the job
// that press started (`jobs/user.py create`), which can have ended long ago.

const REV = '22222222-2222-4222-8222-222222222222'
const OTHER = '33333333-3333-4333-8333-333333333333'
const OUTPUTS = '/api/classes/c1/outputs'
const row = (extra: object = {}) => ({
  revision_id: REV, output: 'spotify_playlist', attempt: 1, state: 'failed', actions: ['retry'], note: null, category: 'rate_limited', ...extra,
})
const job = (id: string, state: string) => json({ job_id: id, class_id: 'c1', kind: 'produce_outputs', state }, 201)
const OLD = () => job('old', 'failed')
const NEW = () => job('new', 'queued')

async function approve(shown: object[], now: () => unknown, start = firstThen(OLD, NEW), turn: () => void = () => undefined) {
  const api = fakeApi({
    'GET /api/auth/session': { authenticated: false, csrf_token: 'x' },
    [`GET ${OUTPUTS}`]: now,
    [`POST ${OUTPUTS}`]: start,
  })
  const key = actionKey('scope')
  const asked = approveOutputs(
    { classId: 'c1', scope: 'scope', input: { revisionId: REV, contentHash: 'h', outputs: ['spotify_playlist'] }, shown: shown.map(decodeOutputStatus) },
    key,
    () => undefined,
    turn,
  )
  const made = await asked.catch((error: unknown) => error)
  return { made, key, keys: api.to('POST', OUTPUTS).map((c) => c.headers.get('Idempotency-Key')), reads: api.to('GET', OUTPUTS).length }
}
const view = (...outputs: object[]) => () => ({ enabled_outputs: ['spotify_playlist'], outputs })

beforeEach(() => { window.sessionStorage.clear() })

describe('approving when the job of an earlier press has ended', () => {
  it.each([
    ['failed', row()],
    ['was given up for another', row({ state: 'in_doubt', actions: [], superseded: true })],
  ])('starts a new one when the page showed that the output %s', async (_, shown) => {
    const { made, key, keys } = await approve([shown], view(shown))
    expect(made).toMatchObject({ id: 'new' })
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(key)
    expect(keys[1]).not.toBe(key)
    expect(actionKey('scope')).toBe(keys[1]) // kept for a repeat, should this answer be lost as well
  })

  it.each([
    ['the page did not show how it ended', [], view(row())],
    ['the page showed an earlier state', [row()], view(row({ category: 'writes_off' }))],
    ['only another version had failed', [row({ revision_id: OTHER })], view(row({ revision_id: OTHER }))],
    ['nothing is left to try again', [row({ state: 'done', actions: [] })], view(row({ state: 'done', actions: [] }))],
    ['the outputs cannot be read', [row()], () => reason(503, 'x')],
  ])('says that the earlier one ended when %s', async (_, shown, now) => {
    const { made, key, keys } = await approve(shown, now)
    expect(made).toBeInstanceOf(EndedStartError)
    expect(keys).toEqual([key])
  })

  it('starts nothing more when a newer press took over', async () => {
    const { made, key, keys } = await approve([row()], view(row()), undefined, () => { throw new SupersededError() })
    expect(made).toBeInstanceOf(SupersededError)
    expect(keys).toEqual([key])
    expect(actionKey('scope')).toBe(key)
  })
})

it('goes to a job that is still open, without another look', async () => {
  const { made, keys, reads } = await approve([row()], view(row()), NEW)
  expect(made).toMatchObject({ id: 'new' })
  expect(keys).toHaveLength(1)
  expect(reads).toBe(0)
})
