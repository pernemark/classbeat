import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import { CLASS_PATH, CONTENT, MOWL_CONNECTION, REV1, classBody, message, revisionBody, summaryBody } from './classFixtures'
import { fakeApi, json, reason } from './fakeApi'
import { CLASS_ID, JOB_ID, SESSION_ROUTES, jobBody } from './jobFixtures'
import { HASH, LIST_ID, SPOTIFY_ID, listBody } from './songFixtures'

// A composer class whose song list waits for approval, and its next step and approval sheet (issue #1656).

export const PAGE = `/classes/${CLASS_ID}`
export const PENDING = `${CLASS_PATH}/pending-messages`
export const APPROVE = `/api/jobs/${JOB_ID}/approve`
export const LIST2 = '66666666-6666-4666-8666-666666666666'
export const HASH2 = 'cd'.repeat(32)
export const JOB2 = 'e1111111-1111-4111-8111-111111111111'
export const DRAFT_ID = 'a9999999-9999-4999-8999-999999999999'
export const OK = { status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }
export const NAME = 'Approve and save'
export const waiting = (list = LIST_ID, hash = HASH, job = JOB_ID) => ({
  songs: { state: 'waiting', job_id: job, revision_id: list, content_hash: hash, expires_at: null },
  open_job_id: job,
  open_job: { id: job, kind: 'design_with_songs', state: 'waiting_for_approval' },
})

export function setup(routes: Record<string, unknown> = {}) {
  const now = { cls: waiting() as Record<string, unknown>, broken: false }
  const messages: unknown[] = []
  const api = fakeApi({
    ...SESSION_ROUTES,
    'GET /api/connections': {
      connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }, { id: SPOTIFY_ID, provider: 'spotify', ...OK }],
      composer_flow: true,
    },
    [`GET ${CLASS_PATH}`]: () => now.broken ? reason(500, 'internal') : classBody({ sport: 'cycling', composer: true, fill_songs: { sketch_revision_id: REV1, attempt: 1, failure: null }, ...now.cls }),
    [`GET ${CLASS_PATH}/revisions`]: { revisions: [summaryBody(REV1, 1, { origin: 'sketch' })] },
    [`GET ${CLASS_PATH}/messages`]: { messages: [message(1, 'user', 'Three climbs', { job_id: JOB_ID, base_revision_id: null })] },
    [`GET ${CLASS_PATH}/revisions/${REV1}`]: revisionBody(REV1, 1, CONTENT, { origin: 'sketch', provenance: { origin: 'sketch' } }),
    [`GET ${CLASS_PATH}/interpretation`]: { interpret_job_id: JOB_ID, items: [], questions: [] },
    [`GET ${CLASS_PATH}/revisions/${LIST_ID}`]: listBody(),
    [`GET ${CLASS_PATH}/revisions/${LIST2}`]: listBody({ id: LIST2, content_hash: HASH2, job_id: JOB2 }),
    [`GET ${PENDING}`]: () => json({ messages }),
    [`POST ${PENDING}`]: (body: unknown) => {
      const one = { ...(body as object), status: 'pending', reason: null, job_id: null, created_at: '2026-11-18T10:00:00Z' }
      messages.push(one)
      return json(one, 201)
    },
    [`POST ${CLASS_PATH}/swap-songs`]: () => json({ job_id: JOB2, kind: 'design_with_songs', state: 'queued' }, 201),
    [`POST ${APPROVE}`]: () => json(jobBody('running', { kind: 'design_with_songs' })),
    ...(routes as Record<string, never>),
  })
  return { api, now, messages }
}

export const bar = () => within(screen.getByTestId('class-step')).getByRole('button', { name: NAME })
export const sheet = () => screen.getByRole('dialog', { name: NAME })
export const inSheet = () => within(sheet()).getByRole('button', { name: NAME })
export const approvals = (api: ReturnType<typeof setup>['api']) => api.to('POST', APPROVE)

/** The page with its sheet open and its button ready to be pressed. */
export async function opened() {
  await screen.findByTestId('class-step')
  await waitFor(() => {
    expect(bar()).toBeEnabled()
  })
  fireEvent.click(bar())
  await waitFor(() => {
    expect(inSheet()).toBeEnabled()
  })
}

/** Answers that wait until the test gives them, one for every call, in any order. */
export function held() {
  const calls: ((answer: Response) => void)[] = []
  return { route: () => new Promise<Response>((resolve) => calls.push(resolve)), calls }
}
