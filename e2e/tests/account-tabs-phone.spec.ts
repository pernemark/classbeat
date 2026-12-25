import { expect, test } from '@playwright/test'
import { CODES } from './lang-url-helpers'

// ADR 0043: on a phone the account tabs are rows of equal cells (three columns; two below 360 px), and no
// tab is cut off or has to be scrolled to. jsdom has no layout, so only a browser can tell. The session is answered by the browser
// itself; the rest of the page may fail to read, which leaves the tabs as they are.

const session = {
  authenticated: true,
  csrf_token: 'c',
  user: { id: 'u1', email: 'ann@example.test', role: 'user' },
  session: { id: 's1', expires_at: '2100-01-01T00:00:00Z', recent_auth: true, mfa: false, stepup: false, admin_pending_mfa: false },
}

const SIZES = [
  { width: 320, rows: 3 },
  { width: 390, rows: 2 },
] as const

for (const { code, width, rows } of CODES.flatMap((code) => SIZES.map((size) => ({ code, ...size })))) {
  test(`every account tab is fully visible at ${String(width)} px in ${code}`, async ({ page }) => {
    // Nothing else is answered: the later route wins for the session.
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: { detail: { reason: 'not_found' } } }))
    await page.route('**/api/auth/session', (route) => route.fulfill({ json: session }))
    await page.setViewportSize({ width, height: 640 })
    await page.goto(`/${code}/account`)
    const tabs = page.getByRole('tab')
    await expect(tabs).toHaveCount(5)
    const found = await tabs.evaluateAll((all) =>
      all.map((tab) => {
        const box = tab.getBoundingClientRect()
        const list = tab.parentElement!.getBoundingClientRect()
        return {
          name: tab.textContent,
          top: Math.round(box.top),
          width: Math.round(box.width),
          height: box.height,
          inside: box.left >= list.left && box.right <= list.right && box.left >= 0 && box.right <= window.innerWidth,
          clipped: tab.scrollWidth > tab.clientWidth || tab.scrollHeight > tab.clientHeight,
        }
      }),
    )
    for (const tab of found) {
      expect(tab.inside, `${String(tab.name)} is inside the list and the window`).toBe(true)
      expect(tab.clipped, `${String(tab.name)} holds its words`).toBe(false)
      expect(tab.height, `${String(tab.name)} is at least 44 px high`).toBeGreaterThanOrEqual(44)
    }
    expect(new Set(found.map((tab) => tab.top)).size, 'rows').toBe(rows)
    expect(new Set(found.map((tab) => tab.width)).size, 'equal cells').toBe(1)
    expect(new Set(found.map((tab) => Math.round(tab.height))).size, 'equal cells').toBe(1)
  })
}
