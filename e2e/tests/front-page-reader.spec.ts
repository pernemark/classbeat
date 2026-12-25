import { expect, test, type Page } from '@playwright/test'

// #1663: the front page's reader is a chunk of its own, asked for after the first paint. The built files are the
// real ones; jsdom has no chunks, no layout and no reload.

const READER = /\/assets\/rideReader-[^/]*\.js(\?.*)?$/
const box = (page: Page) => page.locator('.hero textarea')
const chips = (page: Page) => page.locator('.hero [data-field]')
const top = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!.y

test('typing goes on while the reader is late, and its arrival moves neither the box nor the caret', async ({ page }) => {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(READER, async (route) => {
    await gate
    await route.continue()
  })
  await page.goto('/en')
  await expect(page.getByLabel('Language')).toBeVisible()
  await box(page).click()
  await page.keyboard.type('30 minutes, hard')
  for (let i = 0; i < 'hard'.length; i++) await page.keyboard.press('ArrowLeft')
  await expect(page.getByText('An example, not your class.')).toBeVisible()
  await expect(chips(page)).toHaveCount(0)
  const area = await box(page).elementHandle()
  const before = [await top(page, '.hero h1'), await top(page, '.hero textarea')]
  release()
  await expect(chips(page).first()).toBeVisible()
  expect(await area!.evaluate((element) => element.isConnected && element === document.activeElement)).toBe(true)
  expect([await top(page, '.hero h1'), await top(page, '.hero textarea')]).toEqual(before)
  await page.keyboard.type('two climbs, ')
  await expect(box(page)).toHaveValue('30 minutes, two climbs, hard')
  await expect(page.getByRole('button', { name: 'Change 2 climbs' })).toBeVisible()
})

test('nothing moves when the reader arrives over an empty box', async ({ page }) => {
  await page.addInitScript(() => {
    const seen: number[] = []
    ;(window as unknown as { seen: number[] }).seen = seen
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) seen.push((entry as unknown as { value: number }).value)
    }).observe({ type: 'layout-shift', buffered: false })
  })
  await page.route(READER, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })
  const arrived = page.waitForResponse(READER)
  await page.goto('/en')
  await expect(page.getByLabel('Language')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => {
    ;(window as unknown as { seen: number[] }).seen.length = 0
  })
  await arrived
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as unknown as { seen: number[] }).seen)).toEqual([])
})

test('a reader that is gone costs neither the page, the words nor a reload', async ({ page }) => {
  let asked = 0
  let loads = 0
  page.on('load', () => (loads += 1))
  await page.route(READER, async (route) => {
    asked += 1
    await route.fulfill({ status: 404, body: '' })
  })
  await page.goto('/en')
  await expect.poll(() => asked).toBe(1)
  await box(page).click()
  await page.keyboard.type('two climbs, hard', { delay: 30 })
  await page.waitForTimeout(500)
  expect(asked, 'once more at the next key, and no more').toBe(2)
  expect(loads).toBe(1)
  await expect(box(page)).toHaveValue('two climbs, hard')
  await expect(page.getByText('An example, not your class.')).toBeVisible()
  await expect(page.locator('.hero [role="alert"]')).toHaveCount(0)
  await page.locator('.hero').getByRole('link', { name: 'Join by invite' }).click()
  await expect(page).toHaveURL(/\/en\/signup$/)
  expect(await page.evaluate(() => window.localStorage.getItem('classbeat.words'))).toContain('two climbs, hard')
})

test('no other public page asks for the reader', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => {
    if (/\/assets\/(rideReader|sportHint)-/.test(request.url())) asked.push(page.url())
  })
  for (const path of ['how-it-works', 'features', 'examples', 'examples/hill-challenge', 'help', 'privacy', 'signin', 'signup']) {
    await page.goto(`/en/${path}`)
    await page.waitForLoadState('networkidle')
  }
  expect(asked).toEqual([])
  await page.goto('/en')
  await expect.poll(() => asked.length).toBeGreaterThan(0)
})
