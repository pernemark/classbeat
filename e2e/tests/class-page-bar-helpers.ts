import type { Page, Route } from '@playwright/test'

// A class page answered by the browser itself (`page.route`), for the layout checks of issue #1656: the
// page, its styles and its languages are the real ones, the class is canned. No sign-up, model or fake
// service is needed, and `state` can be put in any shape a check wants. The whole flow on the real
// stack is composer-workspace.spec.ts.

export const CLASS_ID = '22222222-2222-4222-8222-222222222222'
const JOB = '11111111-1111-4111-8111-111111111111'
const SKETCH = 'a1111111-1111-4111-8111-111111111111'
export const LIST = '55555555-5555-4555-8555-555555555555'
export const HASH = 'ab'.repeat(32)
const T = '2026-12-22T10:00:00Z'
const ROLES = ['warm_up', 'climb', 'recovery', 'climb', 'recovery', 'climb', 'sprint', 'cool_down']

export const interval = (sec: number, zone: number) => ({ sec, zone, rpm: [70, 90], standing: false, cue: 'Breathe' })
const SEGMENTS = ROLES.map((role, i) => ({
  name: `Part ${String(i + 1)}`,
  kind: i === 0 ? 'warmup' : i === 7 ? 'cooldown' : 'main',
  intervals: [interval(120, 2), interval(180, role === 'climb' ? 5 : role === 'sprint' ? 7 : 3)],
}))
const TOTAL = 300 * ROLES.length
export const CONTENT = { name: 'Thursday Hill Challenge', description: 'Three climbs.', segments: SEGMENTS }
const connection = (id: string, provider: string) => ({ id, provider, status: 'connected', last_error: null, connected_at: T, last_used_at: null })

export interface Canned {
  composer: boolean
  /** A stored message that waits. */
  pending: boolean
  approvals: unknown[]
  /** The music question is open: a sketch with no songs yet, and Spotify playlists to choose from. */
  asksMusic: boolean
  /** classbeat-player is linked, so Send to player is offered. */
  player: boolean
  /** The classic class's songs are approved, so Change songs is offered. */
  songs: boolean
  /** A song search runs, and this many of the eight songs are ready; the next one starts it again. */
  finding?: { ready: number; again: boolean }
  /** A sketch begun without MOWL (#1664): whether MOWL is connected by now. `searches`: the song searches asked for. */
  begunWithout?: { mowl: boolean; searches: number }
  /** The class's parts, instead of the usual eight. */
  segments?: { name: string; kind: string; intervals: ReturnType<typeof interval>[] }[]
}

export async function cannedClass(page: Page, over: Partial<Canned> = {}): Promise<Canned> {
  const state: Canned = { composer: true, pending: false, approvals: [], asksMusic: false, player: false, songs: false, ...over }
  const base = `/api/classes/${CLASS_ID}`
  const parts = state.segments ?? SEGMENTS
  const content = { ...CONTENT, segments: parts }
  const revision = {
    id: SKETCH, number: 1, parent_id: null, parent_number: null, origin: state.composer ? 'sketch' : 'design_draft', created_at: T, is_current: true,
    summary: { segments: parts.length, intervals: parts.flatMap((s) => s.intervals).length, total_sec: TOTAL }, cost_micros: 0,
  }
  const answers: Record<string, () => unknown> = {
    '/api/auth/session': () => ({
      authenticated: true, csrf_token: 'c', user: { id: 'u1', email: 'ann@example.test', role: 'user' },
      session: { id: 's1', expires_at: '2100-01-01T00:00:00Z', recent_auth: true, mfa: false, stepup: false, admin_pending_mfa: false },
    }),
    '/api/connections': () => ({
      connections: [...(state.begunWithout?.mowl === false ? [] : [connection('c0000000-0000-4000-8000-000000000001', 'mowl')]), connection('c0000000-0000-4000-8000-000000000002', 'spotify')],
      composer_flow: true,
    }),
    '/api/connections/spotify': () => ({
      status: 'connected', last_error: null, last_error_message: null, callback_url: 'http://127.0.0.1/oauth/spotify/callback',
      pool_consent: true, consent_version: 3, consent_text: 'x',
    }),
    '/api/music/mowl-playlists': () => ({
      playlists: ['Hill climbs', 'Sprint set', 'Club classics', 'Cool down'].map((name, i) => ({ spotify_playlist_id: `AbCdEfGhIjKlMnOpQrStU${String(i)}`, name })),
    }),
    '/api/external-operations': () => ({ operations: [] }),
    ...(state.player
      ? { '/api/connections/player': () => ({ status: 'connected', last_error: null, connected_at: T, link_enabled: true }) }
      : {}),
    '/api/settings/public': () => ({ banner: null, signup_mode: 'invite', support_address: 'support@example.test' }),
    [base]: () => ({
      id: CLASS_ID, title: CONTENT.name, created_at: T, updated_at: T, current_revision_id: SKETCH, current_revision_number: 1, revision_count: 1,
      saved: { count: 0, latest_revision_number: null, latest_saved_at: null, latest_up_to_date: null },
      profile: parts.flatMap((s) => s.intervals.map((i) => [i.zone, i.sec])), sport: 'cycling', spotify: false, composer: state.composer,
      ...(state.asksMusic
        ? { open_job_id: null, open_job: null, fill_songs: null, music_decision: { state: 'undecided', choice: null, playlists: 0 } }
        : state.begunWithout !== undefined
        ? { open_job_id: null, open_job: null, fill_songs: null, music_decision: { state: 'decided', choice: 'request', playlists: 0 }, begun_without_mowl: true }
        : state.composer && state.finding !== undefined
        ? { fill_songs: { sketch_revision_id: SKETCH, attempt: 1, failure: null }, open_job_id: JOB, open_job: { id: JOB, kind: 'design_with_songs', state: 'running' } }
        : state.composer
        ? {
            fill_songs: { sketch_revision_id: SKETCH, attempt: 1, failure: null },
            songs: { state: 'waiting', job_id: JOB, revision_id: LIST, content_hash: HASH, expires_at: null },
            open_job_id: JOB, open_job: { id: JOB, kind: 'design_with_songs', state: 'waiting_for_approval' },
          }
        : {
            open_job_id: null, open_job: null,
            ...(state.songs ? { songs: { state: 'approved', job_id: JOB, revision_id: LIST, content_hash: HASH, expires_at: null } } : {}),
          }),
    }),
    [`${base}/revisions`]: () => ({ revisions: [revision] }),
    [`${base}/messages`]: () => ({
      messages: [{ seq: 1, role: 'user', body: 'Three climbs that build.', job_id: JOB, base_revision_id: null, result_revision_id: null, change: null, created_at: T }],
    }),
    [`${base}/revisions/${SKETCH}`]: () => ({ ...revision, kind: 'draft', content, unknown_bpm: [], provenance: { origin: revision.origin } }),
    [`${base}/interpretation`]: () => ({ interpret_job_id: JOB, items: [], questions: [] }),
    [`${base}/pending-messages`]: () => ({
      messages: state.pending ? [{ message_id: 'd1111111-1111-4111-8111-111111111111', body: 'Shorter', status: 'pending', reason: null, job_id: null, created_at: T }] : [],
    }),
    [`${base}/revisions/${LIST}`]: () => ({
      id: LIST, number: 2, kind: 'song_list', created_at: T, parent_id: null, parent_number: null, status: 'waiting', job_id: JOB, expires_at: '2100-01-01T00:00:00Z',
      approved_at: null, content_hash: HASH, mode: 'fill', target_sec: TOTAL, total_sec: TOTAL, crossfade_sec: 0, omitted_no_bpm: 0, note: null,
      songs: ROLES.map((role, i) => ({ position: i + 1, title: `Invented song ${String(i + 1)}`, artist: 'The Invented Band', role, bpm: 100, length_sec: 300, new: false })),
      preview: { content, songs: ROLES.map((_, i) => ({ start: i * 300, end: (i + 1) * 300 })) },
    }),
  }
  const answer = async (route: Route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (state.finding !== undefined && pathname === `/api/jobs/${JOB}`) {
      const job = { id: JOB, kind: 'design_with_songs', state: 'running', stage: 'choose', class_id: CLASS_ID, cancel_requested: false, approval_revision_id: null, expires_at: null, approved_at: null, error_category: null }
      await route.fulfill({ json: job })
      return
    }
    if (state.finding !== undefined && pathname === `/api/jobs/${JOB}/events`) {
      const { ready, again } = state.finding
      const songs = (n: number) => Array.from({ length: n }, (_, i) => ['song_timed', { position: i + 1, of: ROLES.length }] as const)
      const run = [['claimed', { attempt: 1 }], ['stage_started', { stage: 'choose' }]] as const
      const events = [...run, ...songs(ready), ...(again ? [...run, ...songs(1)] : [])]
      const after = Number(request.headers()['last-event-id'] ?? 0)
      const body = events.map(([kind, payload], i) => `id: ${String(i + 1)}\nevent: ${kind}\ndata: ${JSON.stringify(payload)}\n\n`).slice(after).join('')
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `: keepalive\n\n${body}` })
      return
    }
    if (request.method() === 'POST' && state.begunWithout !== undefined && pathname === '/api/connections/mowl') {
      state.begunWithout.mowl = true
      await route.fulfill({ json: connection('c0000000-0000-4000-8000-000000000001', 'mowl') })
      return
    }
    if (request.method() === 'POST') {
      if (state.begunWithout !== undefined && pathname.endsWith('/fill-songs')) state.begunWithout.searches += 1
      if (pathname.endsWith('/approve')) state.approvals.push(request.postDataJSON())
      // No write goes on: the page shows the refusal and stays as it is.
      await route.fulfill({ status: 409, json: { detail: { reason: 'class_busy' } } })
      return
    }
    const body = answers[pathname]?.()
    await route.fulfill(body === undefined ? { status: 404, json: { detail: { reason: 'not_found' } } } : { json: body })
  }
  await page.route((url) => url.pathname.startsWith('/api/'), answer)
  return state
}
