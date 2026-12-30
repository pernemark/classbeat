import { expect, test, type Page } from '@playwright/test'
import { CODES } from './lang-url-helpers'
import { canned } from './start-page'

// ADR 0043, the sweep: a phone 320 px wide whose text is set to 24 px keeps the shells whole. The tab
// bar shows every tab, no label runs into its neighbour, targets stay 44 px, and the header's brand
// keeps clear of the avatar. jsdom has no layout, so only a browser can tell. The session is answered by
// the browser itself; the rest of the page may fail to read, which leaves the shells as they are.

const session = {
  authenticated: true,
  csrf_token: 'c',
  user: { id: 'u1', email: 'ann@example.test', role: 'user' },
  session: { id: 's1', expires_at: '2100-01-01T00:00:00Z', recent_auth: true, mfa: false, stepup: false, admin_pending_mfa: false },
}

/** The reader's default text size, as the browser's own setting does it (Chromium only). */
async function largeText(page: Page) {
  const client = await page.context().newCDPSession(page)
  await client.send('Page.enable')
  await client.send('Page.setFontSizes', { fontSizes: { standard: 24, fixed: 24 } })
}

for (const code of CODES) {
  test(`with 24 px text at 320 px the tab bar and the header are whole in ${code}`, async ({ page }) => {
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: { detail: { reason: 'not_found' } } }))
    await page.route('**/api/auth/session', (route) => route.fulfill({ json: session }))
    await page.setViewportSize({ width: 320, height: 640 })
    await largeText(page)
    await page.goto(`/${code}/account`)
    await expect(page.locator('[data-tab-bar] a')).toHaveCount(5)
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(24)

    const bar = await page.evaluate(() => {
      const width = document.documentElement.clientWidth
      return [...document.querySelectorAll('[data-tab-bar] a')].map((tab) => {
        const box = tab.getBoundingClientRect()
        // what is drawn in the tab: its icon and its label
        const inside = [...tab.children].map((child) => child.getBoundingClientRect())
        return {
          name: tab.getAttribute('aria-label') ?? tab.textContent,
          inView: box.left >= 0 && box.right <= width && inside.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5),
          width: box.width,
          height: box.height,
        }
      })
    })
    for (const tab of bar) {
      expect(tab.inView, `${String(tab.name)} holds its icon and label inside the screen`).toBe(true)
      expect(tab.width, `${String(tab.name)} is at least 44 px wide`).toBeGreaterThanOrEqual(44)
      expect(tab.height, `${String(tab.name)} is at least 44 px high`).toBeGreaterThanOrEqual(44)
    }

    const brand = await page.locator('header .brand-link').boundingBox()
    const avatar = await page.locator('header button').boundingBox()
    expect((avatar?.x ?? 0) - ((brand?.x ?? 0) + (brand?.width ?? 0)), 'the brand keeps clear of the avatar').toBeGreaterThanOrEqual(8)
    expect((avatar?.x ?? 0) + (avatar?.width ?? 0)).toBeLessThanOrEqual(320)
  })
}

/** Each provider's button: the room between its logo and the first letter, and to its two ends. */
const GAPS = { google: 10, microsoft: 12, github: 12 }

for (const px of [16, 24]) {
  for (const code of CODES) {
    test(`the sign-in providers keep their spacing at 320 px in ${code} with ${String(px)} px text`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ baseURL, viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })
      const page = await context.newPage()
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: { detail: { reason: 'not_found' } } }))
      await page.route('**/api/auth/session', (route) => route.fulfill({ json: { authenticated: false, csrf_token: 'a', locales: ['en', 'sv', 'da'] } }))
      await page.route('**/api/auth/oauth/providers', (route) => route.fulfill({ json: { providers: Object.keys(GAPS) } }))
      if (px !== 16) await largeText(page)
      await page.goto(`/${code}/signin`)
      const buttons = page.locator('.auth__social button')
      await expect(buttons).toHaveCount(3)
      const found = await buttons.evaluateAll((all) =>
        all.map((button) => {
          const logo = button.querySelector('svg')!.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(button)
          range.setStartAfter(button.querySelector('svg')!)
          const words = range.getBoundingClientRect()
          return { gap: words.left - logo.right, start: logo.left - button.getBoundingClientRect().left }
        }),
      )
      Object.values(GAPS).forEach((gap, i) => {
        expect(found[i]?.gap).toBeCloseTo(gap, 0)
        expect(found[i]?.start ?? 0).toBeGreaterThanOrEqual(12)
      })
      await context.close()
    })
  }
}

// The start page (#1662): what was read and chosen, its other values, the music question, the notice above
// the ride and the ride itself, in both flows.
const LONG = {
  en: 'A 120 minute ride with sprints and two climbs, progressive, hard, steady, with a sprint finish',
  sv: 'Ett pass på 120 minuter med sprintar och två klättringar, stegrande, hårt, jämnt tempo, med slutspurt',
  da: 'Et hold på 120 minutter med sprints og to stigninger, progressivt, hårdt, jævnt tempo, med slutspurt',
}
for (const composer of [true, false]) {
  for (const code of CODES) {
    test(`with 24 px text at 320 px the start page wraps and never scrolls sideways in ${code}, ${composer ? 'composer' : 'classic'}`, async ({ page }) => {
      await canned(page, composer)
      await page.setViewportSize({ width: 320, height: 640 })
      await largeText(page)
      await page.goto(`/${code}/classes/new`)
      const box = page.locator('form textarea')
      await expect(box).toBeVisible()
      const whole = async (state: string) => {
        const out = await page.evaluate(() => {
          const width = document.documentElement.clientWidth
          const over = Math.max(0, document.documentElement.scrollWidth - width)
          const places = document.querySelectorAll('form button, form select, [data-testid="over-plan"], [data-testid="start-ride"] svg, [data-testid="music-ask"], [data-testid="words-said"]')
          const outside = [...places].flatMap((at) => {
            const { left, right, width: wide } = at.getBoundingClientRect()
            // what is written in a button, not the touch area around it
            const inside = document.createRange()
            inside.selectNodeContents(at)
            const words = inside.getBoundingClientRect()
            const cut = at.matches('button') && (words.left < left - 0.5 || words.right > right + 0.5)
            return wide > 1 && (left < -0.5 || right > width + 0.5 || cut) ? [`${at.tagName} ${at.textContent.slice(0, 40)}`] : []
          })
          return { over, outside }
        })
        expect(out, state).toEqual({ over: 0, outside: [] })
      }
      await whole('empty')
      await box.fill(LONG[code as keyof typeof LONG])
      await expect(page.getByTestId('over-plan')).toBeVisible()
      await expect(page.getByTestId('music-ask')).toBeVisible()
      await whole('read')
      expect((await page.getByTestId('start-ride').locator('svg[role="img"]').boundingBox())!.width).toBeGreaterThanOrEqual(300)
      for (const field of ['length', 'climbs', 'finish']) {
        await page.locator(`[data-testid="read-words"] [data-field="${field}"]`).click()
        await whole(`${field} open`)
        await page.keyboard.press('Escape')
      }
      await page.locator('[data-testid="read-words"] [data-field="climbs"]').click()
      await page.locator('[data-choice]').first().click()
      await expect(page.getByTestId('words-said')).not.toBeEmpty()
      await whole('changed')
      // a full box leaves no room for a sentence
      await box.fill(`${LONG[code as keyof typeof LONG]} ${'x'.repeat(2000)}`.slice(0, 2000))
      await page.locator('[data-testid="music-ask"] button').first().click()
      await expect(page.getByTestId('words-said').locator('svg')).toBeVisible()
      await whole('not changed')
    })
  }
}
