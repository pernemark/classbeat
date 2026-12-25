import type { Page } from '@playwright/test'

// The API of a signed-in instructor's start page, answered in the browser, for the specs that look at the page itself.

const T = '2026-12-22T10:00:00Z'

/** The signed-in instructor's start page; returns the bodies of what was sent. */
export async function canned(page: Page, composer: boolean): Promise<unknown[]> {
  const sent: unknown[] = []
  const connection = (id: string, provider: string) => ({ id, provider, status: 'connected', last_error: null, connected_at: T, last_used_at: null })
  const answers: Record<string, unknown> = {
    '/api/auth/session': {
      authenticated: true, csrf_token: 'c', user: { id: 'u1', email: 'ann@example.test', role: 'user' },
      session: { id: 's1', expires_at: '2100-01-01T00:00:00Z', recent_auth: true, mfa: false, stepup: false, admin_pending_mfa: false },
    },
    '/api/connections': {
      connections: [connection('c0000000-0000-4000-8000-000000000001', 'mowl'), connection('c0000000-0000-4000-8000-000000000002', 'spotify')],
      composer_flow: composer,
    },
    '/api/connections/spotify': {
      status: 'connected', last_error: null, last_error_message: null, callback_url: 'http://127.0.0.1/oauth/spotify/callback',
      pool_consent: true, consent_version: 3, consent_text: 'x',
    },
    '/api/music/mowl-playlists': { playlists: [{ spotify_playlist_id: 'AbCdEfGhIjKlMnOpQrStU0', name: 'Hill climbs' }] },
    '/api/account/plan': {
      plan: 'instructor', name: 'Individual', quality: 'better', source: null, ends_at: null,
      limits: { classes_per_month: 9, revisions_per_class: 10, concurrent_jobs: 2, max_class_minutes: 75 },
      gates: { games: true, races: true, ftp_tests: true }, classes_held: 4, period_end: '2100-01-01T00:00:00Z', cost_share: 0.2, features: [], trial: null,
    },
    '/api/external-operations': { operations: [] },
    '/api/settings/public': { banner: null, signup_mode: 'invite', support_address: 'support@example.test' },
  }
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const request = route.request()
      const { pathname } = new URL(request.url())
      if (request.method() === 'POST') {
        sent.push(request.postDataJSON())
        await route.fulfill({ status: 409, json: { detail: { reason: 'class_busy' } } })
        return
      }
      const body = answers[pathname]
      await route.fulfill(body === undefined ? { status: 404, json: { detail: { reason: 'not_found' } } } : { json: body })
    },
  )
  return sent
}
