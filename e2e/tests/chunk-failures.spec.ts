import { expect, test, type Page } from '@playwright/test'
import { canned } from './start-canned'

// #1663: a chunk that does not load, on the built files. The page reloads once by itself; when that does not help
// it says so. It is never blank, and what stands in the front page's box is never lost. The one chunk that is no
// reason to reload is the front page's reader (front-page-reader.spec.ts).

const WORDS = '30 minutes, two climbs, hard'
const FAILED = 'This could not be loaded.'
const box = (page: Page) => page.locator('.hero textarea')
const kept = (page: Page) => page.evaluate(() => window.localStorage.getItem('classbeat.words'))

/** The chunk `name` is lost `times` times; returns how often it was asked for and how often a page was loaded. */
async function lose(page: Page, name: string, times: number): Promise<{ asked: number; loads: number }> {
  const seen = { asked: 0, loads: 0 }
  page.on('load', () => (seen.loads += 1))
  await page.route(new RegExp(`/assets/${name}-[^/]*\\.js`), async (route) => {
    seen.asked += 1
    if (seen.asked <= times) await route.abort()
    else await route.continue()
  })
  return seen
}

/** The session is answered only when asked to, so that the visitor has time to write; later pages get it at once. */
async function holdSession(page: Page): Promise<() => void> {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/auth/session', async (route) => {
    await gate
    await route.fallback()
  })
  return release
}

for (const words of ['', WORDS]) {
  const what = words === '' ? 'an empty box' : 'words in the box'
  for (const times of [1, 9]) {
    test(`Home does not load ${times === 1 ? 'once' : 'at all'}, with ${what}`, async ({ page }) => {
      await canned(page, true)
      const release = await holdSession(page)
      const seen = await lose(page, 'HomePage', times)
      await page.goto('/en')
      await box(page).fill(words)
      release()
      if (times === 1) await expect(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible()
      else {
        await expect(page.getByRole('alert').filter({ hasText: FAILED })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
        await expect(page.getByRole('button', { name: 'ann@example.test' })).toBeVisible() // the frame stands
      }
      expect(seen).toEqual({ asked: 2, loads: 2 })
      if (words === '') expect(await kept(page)).toBeNull()
      else {
        expect(await kept(page)).toContain(WORDS)
        await page.goto('/en/classes/new')
        await expect(page.locator('form textarea')).toHaveValue(WORDS)
      }
    })
  }

  test(`the reader does not load, with ${what}: no reload, signed out and signed in`, async ({ page }) => {
    const seen = await lose(page, 'rideReader', 99)
    await page.goto('/en')
    await expect.poll(() => seen.asked).toBe(1)
    await box(page).fill(words)
    await page.waitForTimeout(400)
    expect(seen.loads).toBe(1)
    await expect(box(page)).toHaveValue(words)
    await expect(page.getByText(FAILED)).toHaveCount(0)
    await canned(page, true)
    await page.goto('/en')
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible()
    expect(seen.loads).toBe(2)
  })
}

test('a language that does not load once keeps what was typed before the scripts, signed out', async ({ page }) => {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/assets\/index-[^/]*\.js/, async (route) => {
    await gate
    await route.continue()
  })
  const seen = await lose(page, 'sv', 1)
  await page.goto('/sv', { waitUntil: 'commit' })
  await box(page).fill(WORDS)
  release()
  await expect.poll(() => seen.asked).toBe(2)
  await expect(page.getByLabel('Språk')).toBeVisible()
  await expect(box(page)).toHaveValue(WORDS)
  await expect.poll(() => kept(page)).toBeNull()
})

test('a language that never loads leaves the page in English, with the words in the box', async ({ page }) => {
  await lose(page, 'sv', 99)
  await page.goto('/sv')
  await expect(page.getByLabel('Language')).toBeVisible()
  await box(page).fill(WORDS)
  await expect(box(page)).toHaveValue(WORDS)
})

const ID = '11111111-2222-4333-8444-555555555555'
const PAGES: [chunk: string, path: string][] = [
  ['NewClassPage', '/en/classes/new'],
  ['AdvancedClassPage', '/en/classes/new/advanced'],
  ['ClassesPage', '/en/classes'],
  ['ClassPage', `/en/classes/${ID}`],
  ['ClassEditorPage', `/en/classes/${ID}/edit`],
  ['JobPage', `/en/jobs/${ID}`],
  ['MusicPage', '/en/music'],
  ['AccountPage', '/en/account'],
]
for (const signedIn of [true, false]) {
  test(`every page whose chunk is gone says so, ${signedIn ? 'signed in' : 'signed out'}`, async ({ page }) => {
    test.setTimeout(120_000)
    if (signedIn) await canned(page, true)
    for (const [chunk, path] of PAGES) {
      const seen = await lose(page, chunk, 99)
      await page.goto(path)
      await expect(page.getByRole('alert').filter({ hasText: FAILED }), chunk).toBeVisible()
      expect(seen.asked, chunk).toBeGreaterThanOrEqual(1)
      await expect(page.locator('header').first(), chunk).toBeVisible()
      await page.evaluate(() => {
        window.sessionStorage.clear() // the next page may reload by itself again
      })
      await page.unrouteAll()
      if (signedIn) await canned(page, true)
    }
  })
}
