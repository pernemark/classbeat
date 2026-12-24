import { expect, test } from './helpers'
import { instructorWithMowl } from './ai-first-helpers'
import { composerStack, storeComposer } from './composer-release-helpers'
import { CODES } from './lang-url-helpers'

// #1655: on a phone the whole Start button of /classes/new is on the first screen, without scrolling, in both
// flows and all three languages, with MOWL and Spotify connected and the cookie notice answered (the suite's
// default, playwright.config.ts). The text box is set in the body font, and nothing scrolls sideways at 320 px.
// jsdom has no layout, so only a browser can tell.

const PHONE = { width: 390, height: 844 }

composerStack()

test('the Start button is on the first phone screen in both flows, in en, sv and da', async ({ page }) => {
  await instructorWithMowl(page, 'first-screen')
  for (const flow of ['composer', 'classic'] as const) {
    storeComposer(flow === 'composer' ? 'on' : null)
    for (const code of CODES) {
      const where = `${flow}, ${code}`
      await page.setViewportSize(PHONE)
      await page.goto(`/${code}/classes/new`)
      const button = page.locator('form button[type="submit"]')
      await expect(button, where).toBeEnabled()
      // The button's flow: the composer has its sport select, the start screen its sport chips.
      await expect(page.locator('form select'), where).toHaveCount(flow === 'composer' ? 1 : 0)
      // The plan is read and the fonts are in: the page has its final height above the button.
      await expect(page.getByTestId('plan-length'), where).toBeVisible()
      await page.evaluate(() => document.fonts.ready)

      expect(await page.evaluate(() => window.scrollY), where).toBe(0)
      const box = await button.boundingBox()
      expect(box, where).not.toBeNull()
      expect(box!.y, where).toBeGreaterThanOrEqual(0)
      expect(box!.y + box!.height, `${where}: the button ends on the first screen`).toBeLessThanOrEqual(PHONE.height)
      expect(box!.height, where).toBeGreaterThanOrEqual(44)
      // Nothing lies over it: the topmost element at its centre is the button or inside it.
      const topmost = await button.evaluate((element) => {
        const r = element.getBoundingClientRect()
        return element.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })
      expect(topmost, `${where}: the button is not covered`).toBe(true)

      const fonts = await page.evaluate(() => [
        getComputedStyle(document.querySelector('form textarea')!).fontFamily,
        getComputedStyle(document.body).fontFamily,
      ])
      expect(fonts[0], `${where}: the text box uses the body font`).toBe(fonts[1])

      await page.setViewportSize({ width: 320, height: 640 })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        `${where}: no horizontal scroll at 320 px`,
      ).toBeLessThanOrEqual(0)
    }
  }
})
