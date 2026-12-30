import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

// ADR 0043 section 7 (#1665): a slot under the ride fills for each song that is ready, and the titles
// appear with the stored list. The browser itself answers the API, event stream included, so the job can be held at
// any moment; only a browser can tell that a note falls, stands still under reduced motion and what
// is seen above the bottom bar of a small phone.

const CLASS = '22222222-2222-4222-8222-222222222222'
const JOB = '11111111-1111-4111-8111-111111111111'
const REV = 'a1111111-1111-4111-8111-111111111111'
const LIST = '55555555-5555-4555-8555-555555555555'
const T = '2026-12-25T10:00:00Z'
const HASH = 'ab'.repeat(32)
const SONGS = ['Low Tide', 'Paper Lanterns', 'Northbound', 'Gravel and Gold', 'Second Wind', 'Switchback', 'Last Light', 'Slow Return']

const part = (name: string, kind: string, zone: number) => ({ name, kind, intervals: [{ sec: 300, zone, rpm: [80, 90], standing: false, cue: '' }] })
const content = {
  name: 'Thursday hills',
  description: 'Two climbs',
  segments: [part('Warm up', 'warmup', 2), part('First climb', 'main', 4), part('Breathe', 'main', 1), part('Sprint', 'main', 6), part('Cool down', 'cooldown', 1)],
}
const revision = { id: REV, number: 1, parent_id: null, parent_number: null, origin: 'sketch', created_at: T, is_current: true, summary: { segments: 5, intervals: 5, total_sec: 1500 }, cost_micros: 0 }

interface Stage {
  /** The events the job has so far. */
  events: [string, Record<string, unknown>][]
  done: boolean
}

async function answer(page: Page): Promise<Stage> {
  const stage: Stage = {
    events: [
      ['claimed', { attempt: 1 }],
      ['stage_started', { stage: 'choose' }],
    ],
    done: false,
  }
  const job = () => ({
    id: JOB,
    kind: 'design_with_songs',
    state: stage.done ? 'waiting_for_approval' : 'running',
    stage: 'choose',
    class_id: CLASS,
    cancel_requested: false,
    approval_revision_id: stage.done ? LIST : null,
    expires_at: null,
    approved_at: null,
    error_category: null,
  })
  const cls = () => ({
    id: CLASS,
    title: 'Thursday hills',
    created_at: T,
    updated_at: T,
    current_revision_id: REV,
    current_revision_number: 1,
    revision_count: 1,
    saved: { count: 0, latest_revision_number: null, latest_saved_at: null, latest_up_to_date: null },
    profile: [[2, 300]],
    open_job_id: JOB,
    open_job: { id: JOB, kind: 'design_with_songs', state: job().state },
    spotify: true,
    sport: 'cycling',
    composer: true,
    fill_songs: { sketch_revision_id: REV, attempt: 1, failure: null },
    ...(stage.done ? { songs: { state: 'waiting', job_id: JOB, revision_id: LIST, content_hash: HASH, expires_at: null } } : {}),
  })
  const connected = { status: 'connected', last_error: null, connected_at: T, last_used_at: null }
  const bodies: Record<string, () => unknown> = {
    '/api/auth/session': () => ({
      authenticated: true,
      csrf_token: 'c',
      user: { id: 'u1', email: 'ann@example.test', role: 'user' },
      session: { id: 's1', expires_at: '2100-01-01T00:00:00Z', recent_auth: true, mfa: false, stepup: false, admin_pending_mfa: false },
    }),
    '/api/external-operations': () => ({ operations: [] }),
    '/api/settings/public': () => ({ banner: null, signup_mode: 'invite', support_address: 'support@example.test' }),
    '/api/connections': () => ({
      connections: [
        { id: 'c0000000-0000-4000-8000-000000000001', provider: 'mowl', ...connected },
        { id: 'c0000000-0000-4000-8000-000000000002', provider: 'spotify', ...connected },
      ],
      composer_flow: true,
    }),
    [`/api/classes/${CLASS}`]: cls,
    [`/api/classes/${CLASS}/revisions`]: () => ({ revisions: [revision] }),
    [`/api/classes/${CLASS}/revisions/${REV}`]: () => ({ ...revision, kind: 'draft', content, unknown_bpm: [], provenance: { origin: 'sketch' } }),
    [`/api/classes/${CLASS}/messages`]: () => ({
      messages: [{ seq: 1, role: 'user', body: 'Two climbs', job_id: JOB, base_revision_id: null, result_revision_id: null, change: null, created_at: T }],
    }),
    [`/api/classes/${CLASS}/interpretation`]: () => ({ interpret_job_id: JOB, items: [], questions: [] }),
    [`/api/classes/${CLASS}/pending-messages`]: () => ({ messages: [] }),
    [`/api/classes/${CLASS}/revisions/${LIST}`]: () => ({
      id: LIST,
      number: 2,
      kind: 'song_list',
      created_at: T,
      parent_id: null,
      parent_number: null,
      status: 'waiting',
      job_id: JOB,
      expires_at: '2100-01-01T00:00:00Z',
      approved_at: null,
      content_hash: HASH,
      mode: 'fill',
      target_sec: 1500,
      total_sec: 1520,
      crossfade_sec: 9,
      songs: SONGS.map((title, i) => ({ position: i + 1, title, artist: 'Marlo Vance', role: 'climb', bpm: 100, length_sec: 190, new: false })),
      omitted_no_bpm: 0,
      note: '',
      // As the server's: the class designed on the songs, so that the light above the ride names them.
      preview: { content, songs: SONGS.map((_, i) => ({ start: i * 187, end: (i + 1) * 187 })) },
    }),
    [`/api/jobs/${JOB}`]: job,
  }
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === `/api/jobs/${JOB}/events`) {
      // Each connection gets what is new since the last event seen, then ends; the page asks again.
      const after = Number(route.request().headers()['last-event-id'] ?? 0)
      const body = stage.events
        .map(([kind, payload], i) => `id: ${String(i + 1)}\nevent: ${kind}\ndata: ${JSON.stringify(payload)}\n\n`)
        .slice(after)
        .join('')
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `: keepalive\n\n${body}` })
    }
    const found = bodies[path]
    return found === undefined ? route.fulfill({ status: 404, json: { detail: { reason: 'not_found' } } }) : route.fulfill({ json: found() })
  })
  return stage
}

const timed = (position: number): [string, Record<string, unknown>] => ['song_timed', { position, of: SONGS.length }]

/** The slots that are full, the falls started so far, and how far the page reaches past the window. */
const slots = (page: Page) =>
  page.getByTestId('song-slots').evaluate((row) => ({
    all: row.children.length,
    full: row.querySelectorAll('[data-filled="true"]').length,
    falls: (window as unknown as { falls: number }).falls,
    overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
  }))

/** How far the thing's foot is above the bottom bar's message box; negative when the bar covers it. */
const clear = async (page: Page, testId: string) => {
  const [thing, bar] = await Promise.all([page.getByTestId(testId).boundingBox(), page.getByTestId('message-box').boundingBox()])
  return bar!.y - (thing!.y + thing!.height)
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`songs fill their slots one by one and the titles follow (motion: ${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion })
    await page.setViewportSize({ width: 320, height: 568 })
    // A fall lasts a quarter of a second, so it is counted as it starts.
    await page.addInitScript(() => {
      const seen = window as unknown as { falls: number }
      seen.falls = 0
      const animate = Element.prototype.animate
      Element.prototype.animate = function (...args) {
        seen.falls += 1
        return animate.apply(this, args)
      }
    })
    const job = await answer(page)
    await page.goto(`/classes/${CLASS}`)
    await expect(page.getByTestId('running-ride')).toBeVisible()
    await expect(page.getByTestId('song-slots')).toHaveCount(0)
    const ride = (await page.locator('.profile-plot').boundingBox())!

    job.events.push(timed(3))
    await expect(page.getByTestId('songs-ready')).toHaveText('1 of 8 songs ready', { timeout: 15_000 })
    await expect.poll(() => slots(page)).toEqual({ all: 8, full: 1, falls: motion === 'reduce' ? 0 : 1, overflow: 0 })

    job.events.push(timed(6), timed(7))
    await expect(page.getByTestId('songs-ready')).toHaveText('3 of 8 songs ready', { timeout: 15_000 })
    expect((await slots(page)).full).toBe(3)

    // A second attempt: counted from the start, the page says so, and the row keeps its place meanwhile.
    const standing = (await page.getByTestId('song-slots').boundingBox())!
    job.events.push(['claimed', { attempt: 2 }])
    await expect(page.getByText('The work started again')).toBeVisible({ timeout: 15_000 })
    expect(await page.getByTestId('song-slots').boundingBox()).toEqual(standing)
    await expect(page.getByTestId('song-slots')).toHaveCSS('opacity', '0')
    job.events.push(['stage_started', { stage: 'choose' }], timed(1), timed(2), timed(3))
    await expect(page.getByTestId('songs-ready')).toHaveText('3 of 8 songs ready', { timeout: 15_000 })

    // The stage ends with songs never timed: the whole row fades away and keeps its height.
    const row = page.getByTestId('song-slots')
    const height = (await row.boundingBox())!.height
    job.events.push(['stage_started', { stage: 'design' }])
    await expect(row).toHaveCSS('opacity', '0', { timeout: 15_000 })
    expect((await row.boundingBox())!.height).toBe(height)

    job.done = true
    job.events.push(['waiting_for_approval', {}])
    await expect(page.getByTestId('segment-list').getByText('Low Tide')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('running-ride')).toHaveCount(0)
    // The finished chart stands where the ride stood.
    const chart = (await page.locator('.profile-plot').boundingBox())!
    expect({ x: chart.x, y: chart.y, width: chart.width, height: chart.height }).toEqual(ride)
    await expect(page.getByText('25 min', { exact: true })).toBeVisible()
    const rows = page.locator('.songs-arrive li > div + div')
    await expect(rows).toHaveCount(SONGS.length)
    const ends = await rows.evaluateAll((all) =>
      all.map((row) => {
        const style = getComputedStyle(row)
        return style.animationName === 'none' ? 0 : parseFloat(style.animationDelay) + parseFloat(style.animationDuration)
      }),
    )
    if (motion === 'reduce') expect(ends.every((end) => end === 0)).toBe(true)
    else expect(Math.max(...ends)).toBeLessThanOrEqual(1.5)
  })
}

// The ride stays where it is when the list arrives, whatever the state's label is called and how long it is.
const FINISHED = { en: 'Ready to approve', sv: 'Redo att godkännas', da: 'Klar til godkendelse' } as const

for (const [width, height] of [[320, 568], [390, 844], [1024, 768], [1280, 800]] as const) {
  for (const lang of ['en', 'sv', 'da'] as const) {
    test(`the ride does not move when the list arrives (${lang}, ${String(width)}x${String(height)})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      const job = await answer(page)
      await page.goto(`/${lang}/classes/${CLASS}`)
      await expect(page.getByTestId('running-ride')).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const place = async () => (await page.locator('.profile-plot').boundingBox())!
      const before = await place()
      const still = async (when: string) => {
        const now = await place()
        for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(now[side] - before[side]), `${side}, ${when}`).toBeLessThanOrEqual(1)
      }
      job.events.push(timed(2), timed(5))
      await expect(page.getByTestId('songs-ready')).toBeVisible({ timeout: 15_000 })
      await still('songs arriving')
      // The count is seen without scrolling, and once: in the status, or in the light on a screen too short for the status.
      const [seen, other] = height === 568 ? ['light-songs', 'job-status'] as const : ['job-status', 'light-songs'] as const
      await expect(page.getByTestId(seen)).toContainText(/^2 (of|av|af) 8 /)
      if (width < 1024) expect(await clear(page, seen)).toBeGreaterThanOrEqual(0)
      const twice = await page.getByTestId(other).evaluate((e) => [...e.querySelectorAll('*')].filter((one) => /\d (of|av|af) \d/.test(one.textContent!) && one.childElementCount === 0 && one.getBoundingClientRect().width > 1).length)
      expect(twice).toBe(0)
      // Read out once: the light's line is for the eye.
      await expect(page.getByTestId('light-songs')).toHaveAttribute('aria-hidden', 'true')
      await expect(page.getByTestId('songs-ready')).toHaveCount(1)
      if (height === 844) {
        expect(await clear(page, 'song-slots')).toBeGreaterThanOrEqual(0)
        expect(await clear(page, 'job-status')).toBeGreaterThanOrEqual(0)
      }
      job.done = true
      job.events.push(['waiting_for_approval', {}])
      await expect(page.getByTestId('class-state')).toContainText(FINISHED[lang], { timeout: 15_000 })
      await expect(page.getByTestId('running-ride')).toHaveCount(0)
      await expect(page.getByTestId('ride-light')).toContainText('Low Tide')
      await still('the list is here')
      // The state and the length share the row, and nothing is cut off or pushed out.
      const row = page.getByTestId('class-state')
      expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    })
  }
}

test.describe('a phone whose browser shows its own bar', () => {
  test.use({ viewport: { width: 390, height: 640 }, screen: { width: 390, height: 844 } })

  test('has the chart as high as with the bar hidden', async ({ page }) => {
    await answer(page)
    await page.goto(`/classes/${CLASS}`)
    await expect(page.getByTestId('running-ride')).toBeVisible()
    const shown = (await page.locator('.profile-plot').boundingBox())!.height
    await page.setViewportSize({ width: 390, height: 844 })
    expect((await page.locator('.profile-plot').boundingBox())!.height).toBe(shown)
  })
})
