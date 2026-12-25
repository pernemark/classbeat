import { describe, expect, it } from 'vitest'
import { fakeApi, json, reason } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, SESSION_ROUTES, jobBody } from '../test/jobFixtures'
import { OutcomeUnknownError } from './deadline'
import { createDesignJob, type DesignInput } from './jobs'
import { EndedStartError } from './keyedStart'
import { checkHandoff, designOnMix } from './swedebeatMatch'

// What a start makes of an answer (`keyedStart`): an earlier press's job that is over is never this one's.

const KEY = '0123456789abcdef'
const JOB = `GET /api/jobs/${JOB_ID}`
const silent = () => undefined

describe('a job', () => {
  const start = (answer: () => Response) => {
    fakeApi({ ...SESSION_ROUTES, 'POST /api/jobs': answer })
    return createDesignJob({} as DesignInput, KEY, silent)
  }
  it.each(['completed', 'failed', 'cancelled', 'expired'])('that is %s was made by an earlier press', async (state) => {
    const error = await start(() => json(jobBody(state), 200)).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(EndedStartError)
    expect(error).toMatchObject({ classId: CLASS_ID, finished: state === 'completed' })
  })
  it.each(['queued', 'running', 'waiting_for_approval'])('that is %s is followed, whoever made it', async (state) => {
    await expect(start(() => json(jobBody(state), 200))).resolves.toMatchObject({ id: JOB_ID, state })
  })
})

describe.each([
  ['check', (key: string) => checkHandoff('c1', null, key, silent)],
  ['design', (key: string) => designOnMix('c1', key, silent)],
])('the %s of a Swedebeat mix, whose answer does not say how the job stands', (path, start) => {
  const at = `POST /api/classes/c1/swedebeat-handoff/${path}`
  const answer = { job_id: JOB_ID, handoff: null, revision_id: null, designed: false }

  it('asks nothing more about a job that was just made', async () => {
    const api = fakeApi({ ...SESSION_ROUTES, [at]: () => json(answer, 201) })
    await expect(start(KEY)).resolves.toMatchObject({ jobId: JOB_ID })
    expect(api.to('GET', `/api/jobs/${JOB_ID}`)).toHaveLength(0)
  })
  it('looks at an earlier one: over', async () => {
    fakeApi({ ...SESSION_ROUTES, [at]: () => json(answer, 200), [JOB]: jobBody('failed') })
    await expect(start(KEY)).rejects.toBeInstanceOf(EndedStartError)
  })
  it('looks at an earlier one: still running', async () => {
    fakeApi({ ...SESSION_ROUTES, [at]: () => json(answer, 200), [JOB]: jobBody('running') })
    await expect(start(KEY)).resolves.toMatchObject({ jobId: JOB_ID })
  })
  it('claims nothing when that look brings nothing', async () => {
    fakeApi({ ...SESSION_ROUTES, [at]: () => json(answer, 200), [JOB]: () => reason(503, 'busy') })
    await expect(start(KEY)).rejects.toBeInstanceOf(OutcomeUnknownError)
  })
  it('takes the answer that needs no job as it is', async () => {
    fakeApi({ ...SESSION_ROUTES, [at]: () => json({ ...answer, job_id: null, designed: true }, 200) })
    await expect(start(KEY)).resolves.toMatchObject({ jobId: null })
  })
})

// A new sender of a key belongs in `keyedStart`; these are the ones that do not take an ended job for a new one,
// or that #1652 has still to replace.
const OTHERS = [
  'api/billing.ts', // no job: the key makes one order
  'api/classDuplicate.ts',
  'api/interpret.ts', // `createInterpretJob`: a new key per press
  'api/jobs.ts', // revise and refit
  'api/playerSend.ts',
  'api/resumePlaylist.ts',
  'api/saving.ts',
  'api/studioOutputStates.ts', // answers with the output as it stands; a new key per press
  'api/studioOutputs.ts', // `createStudioReviseJob`
  'api/swapSong.ts', // the swap stops the list it is about
]
it('is how a key is sent, with known exceptions', () => {
  const sources = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
  const sending = Object.entries(sources)
    .filter(([path, text]) => !/\.test\.|\/test\//.test(path) && text.includes("{ 'Idempotency-Key':"))
    .map(([path]) => path.replace(/^\.\//, 'api/').replace(/^\.\.\//, ''))
  expect(sending.sort()).toEqual([...OTHERS, 'api/keyedStart.ts'].sort())
})
