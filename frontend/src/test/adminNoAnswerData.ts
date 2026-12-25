// What the admin no-answer tests send and read; the shapes of backend/src/classbeat/admin/.
import { SIGNED_IN } from './fakeApi'

export const ADMIN = { ...SIGNED_IN, user: { ...SIGNED_IN.user, role: 'admin' } }
export const BASE = { 'GET /api/auth/session': ADMIN, 'GET /api/admin/whoami': { email: 'ann@example.test' } }
export const USER = '11111111-2222-3333-4444-555555555555'
export const USER_PATH = `/api/admin/users/${USER}`
export const INVITES = '/api/admin/invites?offset=0&limit=50'
export const CODES = '/api/admin/redeem-codes?offset=0&limit=50'
export const REQUESTS = '/api/admin/invite-requests'
export const PENDING_PAGE = `${REQUESTS}?state=pending&offset=0&limit=50`
/** What the page reads to see whether a request still waits. */
export const PENDING_LOOK = `${REQUESTS}?state=pending&offset=0&limit=100`

export const ENTITLEMENT = {
  id: 'e1', plan_id: 'pro', features: [], source: 'grant', starts_at: '2026-10-01T00:00:00Z', ends_at: null,
  note: 'press', revoked_at: null, created_at: '2026-10-01T00:00:00Z', active: true,
}
export const CREDIT = {
  id: 'l1', period: '2026-11-01', plan_id: 'free', state: 'committed', reason: null, settled_at: null, created_at: '2026-11-02T00:00:00Z',
}
export function detail(more: object = {}) {
  return {
    id: USER, email: 'rider@example.test', created_at: '2026-10-01T10:00:00Z', role: 'user', disabled_at: null,
    plan: { id: 'free', name: 'Free', source: null, ends_at: null }, features: [], classes_held: 1, classes_limit: 3,
    cost_micros: 0, entitlements: [], ledger: [], connections: [], ...more,
  }
}

export const invite = (id: string, state = 'active') => ({
  id, created_by: null, used_by: null, created_at: '2026-10-31T00:00:00Z', expires_at: '2026-11-07T00:00:00Z', used_at: null, state,
})
export const redeemCode = (id: string, label: string, more: object = {}) => ({
  id, label, plan_id: 'pro', features: [], grant_days: 30, max_redemptions: 10, redeemed_count: 0,
  expires_at: '2027-01-01T00:00:00Z', disabled_at: null, created_by: null, created_at: '2026-10-31T00:00:00Z', state: 'active', ...more,
})
export const invites = (...rows: object[]) => ({ invites: rows, next_offset: null })
export const codes = (...rows: object[]) => ({ redeem_codes: rows, next_offset: null })

export const request = (id: string, email: string) => ({
  id, email, heard_from: null, instructor: false, locale: 'en', has_account: false, state: 'pending', plan_id: null,
  grant_days: null, invite: null, decided_by: null, decided_at: null, created_at: '2026-11-10T10:00:00Z',
})
export const queue = (...requests: object[]) => ({ requests, next_offset: null, pending: requests.length })

const PLAN = {
  id: 'free', name: 'Free', rank: 0, classes_per_month: 3, revisions_per_class: 3, concurrent_jobs: 1,
  monthly_cost_micros: 10_000_000, max_class_minutes: 60, games_allowed: true, races_allowed: true, ftp_tests_allowed: true,
  monthly_price_cents: null, intro_price_cents: null, intro_price_until: null, currency: null, saves_per_hour: null,
  saves_per_day: null, features: [], updated_at: '2026-10-31T08:00:00Z', updated_by: null,
}
const flagRow = (key: string, more: object = {}) => ({
  key, source: 'environment', effective: 'on', environment: 'on', stored: null, stored_valid: true,
  environment_note: null, updated_at: null, updated_by: null, ...more,
})
export function settings({ song = null as string | null, classes = 3 } = {}) {
  return {
    flags: [flagRow('song_picking', { stored: song, source: song === null ? 'environment' : 'database' })],
    plans: [{ ...PLAN, classes_per_month: classes }],
    bounds: {
      classes_per_month: 200, revisions_per_class: 25, concurrent_jobs: 2, monthly_cost_micros: 300_000_000,
      max_class_minutes: 180, trial_days: 30, saves_per_hour: 30, saves_per_day: 100,
    },
    read_only: {
      agent_job_cost_micros: 1, song_job_cost_micros: 1, billing_enabled: false, mail_configured: true, unused_tier_invites: 0,
    },
  }
}

export function mail({ sender = null as string | null, off = [] as string[] } = {}) {
  return {
    settings: [flagRow('mail_sender_name', { stored: sender, effective: sender ?? 'classbeat' })],
    kinds: [
      { id: 'weekly_news', category: 'optional', essential: false, user_can_opt_out: true, admin_can_disable: true, enabled: !off.includes('weekly_news') },
    ],
  }
}

export function models(model = 'old-model') {
  return {
    plans: [{ id: 'free', name: 'Free', rank: 0, route_key: 'standard', quality: 'standard' }],
    routes: [{ route_key: 'standard', stage_group: 'design', provider: 'acme', model, effort: 'low', set_at: '2026-10-01T00:00:00Z', set_by: 'ann@example.test', stale: [], refused_by_worker: false }],
    catalog: ['old-model', 'new-model'].map((name) => ({ provider: 'acme', model: name, efforts: ['low'], data_policy: 'ok', enabled: true })),
    results: [],
  }
}
