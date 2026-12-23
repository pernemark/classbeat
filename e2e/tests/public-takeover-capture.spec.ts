import { expect, test } from '@playwright/test'
import { observe, seen } from './public-takeover-observe'
import { shoot } from './public-takeover-visual'

// The takeover gate's own measurement (#1614): its screenshots must not count as layout shifts on a
// slow machine, and a real shift must still count.

test.use({ viewport: { width: 1440, height: 900 } })

test('the gate does not count the shifts its own screenshot makes', async ({ page }) => {
  await page.addInitScript(observe)
  await page.goto('/en')
  await expect(page.locator('#root .flywheel')).toBeAttached()
  await page.waitForLoadState('networkidle')

  await shoot(page, 'capture-check')

  // `countRecentInput` reads the frames as a slow machine has them: past Chromium's 500 ms of grace.
  const after = await seen(page, { countRecentInput: true })
  expect(after.shifts, `layout shifts: ${JSON.stringify(after.shiftSources)}`).toBeLessThan(0.05)

  // A real shift after the screenshot still fails the limit (moved through the CSSOM: the CSP allows it).
  await page.evaluate(() => {
    const sheet = document.styleSheets[0]
    sheet?.insertRule('.flywheel { left: 30% !important; }', sheet.cssRules.length)
  })
  await expect.poll(async () => (await seen(page, { countRecentInput: true })).shifts, 'a real shift was not counted').toBeGreaterThan(0.05)
})
