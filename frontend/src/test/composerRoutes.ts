import { CLASS_PATH, CONTENT, MOWL_CONNECTION, REV1, classBody, message, revisionBody, summaryBody } from './classFixtures'
import { json, type Handler } from './fakeApi'
import { CLASS_ID, JOB_ID } from './jobFixtures'
import { HASH, LIST_ID, SPOTIFY_ID, SPOTIFY_STATUS_OK, listBody } from './songFixtures'

// The routes of a composer class whose sketch is current, for tests of slow and lost answers (#1652). `now` is
// what the class answers: a test changes it to say what the server did.

export const COMPOSER_PAGE = `/en/classes/${CLASS_ID}`
export const PENDING = `${CLASS_PATH}/pending-messages`
export const FILL = `${CLASS_PATH}/fill-songs`
export const FILLED = { sketch_revision_id: REV1, attempt: 1, failure: null }
export const APPROVED = { state: 'approved', job_id: JOB_ID, revision_id: LIST_ID, content_hash: HASH, expires_at: null }
const OK = { status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }

export type Routes = Record<string, Handler | object>

export function composerRoutes(cls: Record<string, unknown> = {}) {
  const now = { cls, messages: [] as unknown[] }
  const routes: Routes = {
    'GET /api/connections': {
      connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }, { id: SPOTIFY_ID, provider: 'spotify', ...OK }],
      composer_flow: true,
    },
    'GET /api/connections/spotify': { ...SPOTIFY_STATUS_OK, status: 'connected', pool_consent: true, consent_version: 1, consent_text: 'The sentence.' },
    'GET /api/music/mowl-playlists': { playlists: [] },
    [`GET ${CLASS_PATH}`]: () => classBody({ sport: 'cycling', composer: true, ...now.cls }),
    [`GET ${CLASS_PATH}/revisions`]: { revisions: [summaryBody(REV1, 1, { origin: 'sketch' })] },
    [`GET ${CLASS_PATH}/messages`]: { messages: [message(1, 'user', 'Forty-five minutes, three climbs', { job_id: JOB_ID, base_revision_id: null })] },
    [`GET ${CLASS_PATH}/revisions/${REV1}`]: revisionBody(REV1, 1, CONTENT, { origin: 'sketch', provenance: { origin: 'sketch' } }),
    [`GET ${CLASS_PATH}/interpretation`]: { interpret_job_id: JOB_ID, items: [], questions: [], pinned_songs: [{ title: 'Africa', artist: 'Toto' }] },
    [`GET ${CLASS_PATH}/revisions/${LIST_ID}`]: listBody(),
    [`GET ${PENDING}`]: () => json({ messages: now.messages }),
  }
  return { now, routes }
}
