import { expect, test, type Page } from '@playwright/test'
import { CODES, WORDS, type Code } from './lang-url-helpers'

// #1272 and ADR 0043: the signed-out header (brand, Sign in, Sign up) is one row on a phone in every
// language, and the language picker is at the foot of the page there; from 35rem it is in the header. The
// rule is in components/shell/SignedOutHeader.tsx (frontend/src/components/shell/signedOutHeader.test.tsx).

const WIDTHS = [320, 360, 390, 412] as const
/** One 44 px row, the header's 8 px padding above and below, and its 1 px border. */
const ONE_ROW_PX = 61

interface Controls {
  rows: number
  headerHeight: number
  /** the visible links and the select of the header, with their boxes */
  boxes: { name: string; left: number; right: number; top: number; height: number }[]
  overflow: number
}

/** Reads the header's controls (the site links are hidden on a phone and are not counted). */
async function readHeader(page: Page): Promise<Controls> {
  return page.evaluate(() => {
    const header = document.querySelector('header')
    if (!header) throw new Error('no header')
    const boxes = [...header.querySelectorAll<HTMLElement>('a, select')]
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.height > 0)
      .map(({ el, box }) => ({
        name: el.getAttribute('aria-label') ?? el.textContent.trim(),
        left: box.left,
        right: box.right,
        top: box.top,
        height: box.height,
      }))
    return {
      rows: new Set(boxes.map((b) => Math.round(b.top))).size,
      headerHeight: header.getBoundingClientRect().height,
      boxes,
      overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
    }
  })
}

async function open(page: Page, code: Code, width: number, path = '') {
  await page.setViewportSize({ width, height: 700 })
  await page.goto(`/${code}${path}`)
  // the account controls arrive with the session: wait for the picker, which is part of the header's height
  await expect(page.getByLabel(WORDS[code].language)).toBeVisible()
}

for (const scheme of ['light', 'dark'] as const) {
  for (const code of CODES) {
    for (const width of WIDTHS) {
      test(`the signed-out header is one row at ${String(width)} px in ${code}, ${scheme}`, async ({ page }) => {
        // the saved theme is what the page follows (public/theme-init.js), not the browser's
        await page.addInitScript((theme) => {
          try {
            window.localStorage.setItem('cb-theme', theme)
          } catch {
            /* storage blocked: the device's theme is checked instead */
          }
        }, scheme)
        await open(page, code, width)
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)
        const header = await readHeader(page)
        // brand, Sign in, Sign up: all three there and none cut off
        expect(header.boxes).toHaveLength(3)
        expect(header.rows).toBe(1)
        expect(header.headerHeight).toBeLessThanOrEqual(ONE_ROW_PX)
        expect(header.overflow).toBeLessThanOrEqual(0)
        for (const box of header.boxes) {
          expect(box.left, box.name).toBeGreaterThanOrEqual(0)
          expect(box.right, box.name).toBeLessThanOrEqual(width)
          expect(box.height, `${box.name} is at least 44 px high`).toBeGreaterThanOrEqual(44)
        }
        // the language choice is at the foot of the page
        await expect(page.getByRole('contentinfo').getByLabel(WORDS[code].language)).toBeVisible()
      })
    }
  }
}

test('the sign-in and sign-up pages carry the same one-row header in Swedish on 320 px', async ({ page }) => {
  for (const path of ['/signin', '/signup']) {
    await open(page, 'sv', 320, path)
    expect((await readHeader(page)).rows, path).toBe(1)
  }
})

test('a wide screen has the language picker in the header, on the one row', async ({ page }) => {
  for (const code of CODES) {
    await open(page, code, 600)
    const header = await readHeader(page)
    expect(header.rows, `${code} at 600 px`).toBe(1)
    await expect(page.getByRole('banner').getByLabel(WORDS[code].language)).toBeVisible()
  }
  await open(page, 'sv', 1280)
  expect((await readHeader(page)).rows).toBe(1)
})
