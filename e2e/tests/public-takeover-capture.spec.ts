import { expect, test, type Page } from '@playwright/test'
import { capturing, observe, recorded, seen } from './public-takeover-observe'
import { shoot } from './public-takeover-visual'

// The takeover gate's own measurement (#1614): what its screenshots make Chromium report is left out,
// and a real shift still counts, read the way the cells read it.

test.use({ viewport: { width: 1440, height: 900 } })

const LIMIT = 0.05

/** Moves the flywheel (through the CSSOM: the CSP allows it) and waits for the frames that report it. */
async function moveFlywheel(page: Page, left: string): Promise<void> {
  await page.evaluate(
    (value) =>
      new Promise<void>((resolve) => {
        const sheet = document.styleSheets[0]
        sheet?.insertRule(`.flywheel { left: ${value} !important; }`, sheet.cssRules.length)
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
    left,
  )
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(observe)
  await page.goto('/en')
  await expect(page.locator('#root .flywheel')).toBeAttached()
  await page.waitForLoadState('networkidle')
})

test('the gate does not count the shifts its own screenshot makes', async ({ page }) => {
  await shoot(page, 'capture-check')

  const after = await seen(page)
  expect(after.shifts, `layout shifts: ${JSON.stringify(after.shiftSources)}`).toBeLessThan(LIMIT)

  // Past Chromium's 500 ms, a shift still names the screenshot's resize as the latest input. That is
  // why a late frame of a slow machine (`hadRecentInput` false) is still known as the screenshot's.
  await page.waitForTimeout(700)
  await moveFlywheel(page, '30%')
  const { entries, captures } = await recorded(page)
  const [from, to] = captures[0] ?? [0, 0]
  const late = entries.at(-1)
  expect(late?.recentInput).toBe(false)
  expect(late?.lastInput).toBeGreaterThanOrEqual(from)
  expect(late?.lastInput).toBeLessThanOrEqual(to)
  // It is after the window, so it counts.
  expect((await seen(page)).shifts, 'a real shift was not counted').toBeGreaterThan(LIMIT)
})

test('a shift right after a screenshot counts', async ({ page }) => {
  await shoot(page, 'capture-check-soon')
  await moveFlywheel(page, '30%')
  expect((await seen(page)).shifts, 'a real shift was not counted').toBeGreaterThan(LIMIT)
})

test('a shift while a screenshot is still being prepared counts', async ({ page }) => {
  await capturing(page, async () => {
    await moveFlywheel(page, '30%')
    return page.screenshot({ fullPage: true })
  })
  expect((await seen(page)).shifts, 'a real shift was not counted').toBeGreaterThan(LIMIT)
})

test('a screenshot that fails still closes its window', async ({ page }) => {
  await expect(capturing(page, () => Promise.reject(new Error('no picture')))).rejects.toThrow('no picture')
  expect((await recorded(page)).captures).toHaveLength(1)
  // No resize happened in that window, so nothing in it is left out.
  await moveFlywheel(page, '30%')
  expect((await seen(page)).shifts).toBeGreaterThan(LIMIT)
})
