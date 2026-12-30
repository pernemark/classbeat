import type { Locator, Page } from '@playwright/test'
import { expect, test } from './helpers'
import { instructorWithMowl } from './ai-first-helpers'
import { composerStack, storeComposer } from './composer-release-helpers'
import { CODES } from './lang-url-helpers'
import { PLAYLISTS } from './design-helpers'

// #1655: on a phone the whole Start button of /classes/new is on the first screen, without scrolling, in both
// flows and all three languages, with MOWL and Spotify connected and the cookie notice answered (the suite's
// default, playwright.config.ts). The text box is set in the body font, and nothing scrolls sideways at 320 px.
// jsdom has no layout, so only a browser can tell.

const PHONE = { width: 390, height: 844 }

composerStack()

/** The working-playlist consent: without it the start screen (flag off) keeps its button disabled. */
async function allowWorkingPlaylist(page: Page): Promise<void> {
  await page.goto('/account/spotify')
  await page.getByRole('switch', { name: 'Allow the working playlist' }).click()
  await expect(page.getByTestId('spotify-consent-state')).toHaveText('You have allowed the working playlist.')
}

/** How many pixels of `panel` lie over `button`: 0 when the two boxes are apart. */
async function overlap(panel: Locator, button: Locator): Promise<number> {
  const [a, b] = [(await panel.boundingBox())!, (await button.boundingBox())!]
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return Math.max(0, width) * Math.max(0, height)
}

test('the Start button is on the first phone screen in both flows, in en, sv and da', async ({ page }) => {
  await instructorWithMowl(page, 'first-screen')
  await allowWorkingPlaylist(page)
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
      // #1662: the ride under the form starts on the first screen too.
      const ride = await page.getByTestId('start-ride').locator('svg[role="img"]').boundingBox()
      expect(ride!.y, `${where}: the ride's top is on the first screen`).toBeLessThan(PHONE.height)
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

for (const size of [PHONE, { width: 1280, height: 800 }]) {
  test(`an open music panel never lies over the button, at ${String(size.width)} px`, async ({ page }) => {
    await instructorWithMowl(page, `panel-${String(size.width)}`)
    await allowWorkingPlaylist(page)
    for (const flow of ['composer', 'classic'] as const) {
      storeComposer(flow === 'composer' ? 'on' : null)
      await page.setViewportSize(size)
      await page.goto('/en/classes/new')
      const button = page.locator('form button[type="submit"]')
      await expect(button, flow).toBeEnabled()
      const opener = page.getByRole('button', { name: flow === 'composer' ? /^Add music/ : /^Music/ })
      await opener.click()
      const panel =
        flow === 'composer'
          ? page.getByRole('group', { name: 'Add music to your request' })
          : page.getByRole('radiogroup', { name: 'Music for this class' })
      await expect(panel, flow).toBeVisible()
      expect(await overlap(panel, button), `${flow}: the open panel is clear of the button`).toBe(0)
      if (flow === 'composer') {
        // It stays open after a pick, still clear of the button, and Escape gives the focus back.
        await panel.getByRole('button', { name: PLAYLISTS.draft.name }).click()
        await expect(panel).toBeVisible()
        expect(await overlap(panel, button), `${flow}: still clear after a pick`).toBe(0)
        await page.keyboard.press('Escape')
        await expect(panel).toHaveCount(0)
        await expect(opener).toBeFocused()
      }
    }
  })
}
