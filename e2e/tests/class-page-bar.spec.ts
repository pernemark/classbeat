import { expect, test, type Locator, type Page } from '@playwright/test'
import { CLASS_ID, HASH, LIST, cannedClass } from './class-page-bar-helpers'
import { CODES } from './lang-url-helpers'

// Issue #1656, ADR 0043 section 3: a composer class page has one bar at the bottom of a phone, with the
// class's next step on screen at every scroll position, and the ride is at least 200 px tall. jsdom has
// no layout, so only a browser can tell.

const PHONE = { width: 390, height: 844 }

interface Box {
  x: number
  y: number
  width: number
  height: number
}
const box = async (one: Locator): Promise<Box> => {
  const found = await one.boundingBox()
  expect(found).not.toBeNull()
  return found!
}
/** The next step's button (any language: by test id). */
const step = (page: Page) => page.getByTestId('class-step').getByRole('button')

async function open(page: Page, path = `/en/classes/${CLASS_ID}`): Promise<void> {
  await page.goto(path)
  await expect(page.locator('svg.profile-plot')).toBeVisible()
}

/** The whole element is inside the window and nothing lies over its middle. */
async function onScreen(page: Page, one: Locator): Promise<boolean> {
  const { height } = page.viewportSize()!
  return one.evaluate((element, bottom) => {
    const r = element.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return r.top >= 0 && r.bottom <= bottom && element.contains(hit)
  }, height)
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

for (const code of CODES) {
  test(`on a phone the next step is on screen at every scroll position in ${code}`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await cannedClass(page)
    await open(page, `/${code}/classes/${CLASS_ID}`)
    await expect(step(page)).toBeEnabled()
    await expect(page.locator('[data-tab-bar]')).toHaveCount(0)
    const message = page.getByTestId('message-box').locator('textarea')
    const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
    expect(end, 'the page is long enough for the check to mean something').toBeGreaterThan(PHONE.height)
    for (const part of [0, 0.25, 0.5, 0.75, 1]) {
      await page.evaluate((y) => {
        window.scrollTo(0, y)
      }, end * part)
      expect(await onScreen(page, step(page)), `the button at ${String(part * 100)} %`).toBe(true)
      expect(await onScreen(page, message), `the message box at ${String(part * 100)} %`).toBe(true)
    }
    // The end of the page is above the bar.
    const footer = await box(page.locator('#main-content > div > footer'))
    expect(footer.y + footer.height).toBeLessThanOrEqual((await box(page.getByTestId('class-bar'))).y)
    expect(await sideways(page)).toBeLessThanOrEqual(0)
  })
}

test('with the keyboard open the button and the message box are both on screen, one over the other', async ({ page }) => {
  // An on-screen keyboard that resizes the page leaves about half of the screen.
  await page.setViewportSize({ width: 390, height: 450 })
  await cannedClass(page)
  await open(page)
  const message = page.getByTestId('message-box').locator('textarea')
  await message.click()
  await page.keyboard.type('Make the last climb longer')
  expect(await onScreen(page, step(page))).toBe(true)
  expect(await onScreen(page, message)).toBe(true)
  const [button, text] = [await box(step(page)), await box(message)]
  expect(button.y + button.height).toBeLessThanOrEqual(text.y)
})

for (const { width, height } of [
  { width: 320, height: 640 },
  { width: 640, height: 400 }, // 1280 x 800 at 200 % zoom
]) {
  test(`nothing scrolls sideways and the step is in reach at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await cannedClass(page, { pending: true })
    await open(page)
    await expect(page.getByTestId('step-wait')).toBeVisible()
    await expect(step(page)).toBeDisabled()
    expect(await sideways(page)).toBeLessThanOrEqual(0)
    expect(await onScreen(page, step(page))).toBe(true)
    expect((await box(page.getByTestId('class-bar'))).height, 'the bar leaves room for the class').toBeLessThanOrEqual(height / 2)
  })
}

test('the bar never hides what has the focus', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await cannedClass(page)
  await open(page)
  await expect(step(page)).toBeEnabled()
  let seen = 0
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press(key)
      const hidden = await page.evaluate(() => {
        const element = document.activeElement
        if (element === null || element === document.body || element.id === 'main-content') return null
        if (element.closest('[data-class-bar], header, [href="#main-content"]') !== null) return null
        const r = element.getBoundingClientRect()
        const bar = document.querySelector('[data-class-bar]')!.getBoundingClientRect()
        const header = document.querySelector('header')!.getBoundingClientRect()
        return r.bottom > bar.top + 1 || r.top < header.bottom - 1 ? `${element.tagName} ${element.textContent}` : ''
      })
      if (hidden === null) continue
      seen += 1
      expect(hidden).toBe('')
    }
  }
  expect(seen).toBeGreaterThan(10)
})

test('the open Add music panel is scrolled clear of the bar', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await cannedClass(page, { asksMusic: true })
  await open(page)
  await page.getByRole('button', { name: 'Share playlists' }).click()
  const add = page.getByRole('button', { name: /^Add music/ }).and(page.locator('[aria-expanded]'))
  // The button right above the bar, so its panel opens below the screen's free part.
  await add.evaluate((button) => {
    const bar = document.querySelector('[data-class-bar]')!.getBoundingClientRect()
    window.scrollBy(0, button.getBoundingClientRect().bottom - bar.top + 8)
  })
  await add.click()
  const panel = page.getByRole('group', { name: 'Add music to your request' })
  await expect(panel).toBeVisible()
  await expect
    .poll(async () => {
      const [shown, bar] = [await box(panel), await box(page.getByTestId('class-bar'))]
      return bar.y - shown.y - shown.height
    })
    .toBeGreaterThanOrEqual(0)
  expect((await box(panel)).y, 'its top is on screen too').toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(add).toBeFocused()
})

test('the sheet opens over the page, approves nothing by itself and gives the focus back', async ({ page }) => {
  await page.setViewportSize(PHONE)
  const canned = await cannedClass(page)
  await open(page)
  await expect(step(page)).toBeEnabled()
  // A double click on the bar: its second half must not land on the sheet's button.
  await step(page).dblclick()
  const sheet = page.getByRole('dialog', { name: 'Approve and save' })
  await expect(sheet).toBeFocused()
  const approve = sheet.getByTestId('approve-now')
  await expect(approve).toBeEnabled()
  expect(await onScreen(page, approve)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(step(page)).toBeFocused()
  expect(canned.approvals).toEqual([])

  await step(page).click()
  await approve.click()
  await expect.poll(() => canned.approvals).toEqual([{ revision_id: LIST, content_hash: HASH, save: true }])
})

test('on a wide screen the step is in the title line, on the first screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await cannedClass(page)
  await open(page)
  await expect(step(page)).toHaveCount(1)
  expect(await onScreen(page, step(page))).toBe(true)
  expect((await box(step(page))).y).toBeLessThan((await box(page.locator('svg.profile-plot'))).y)
})

for (const composer of [true, false]) {
  test(`the plot is at least 200 px tall on a phone and not stretched (${composer ? 'composer' : 'classic'} class page)`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await cannedClass(page, { composer })
    await open(page)
    const drawn = () =>
      page.locator('svg.profile-plot').evaluate((svg: SVGSVGElement) => {
        const matrix = svg.getScreenCTM()!
        // The zone lines and, lowest, the time axis: the lines as wide as the plot.
        const wide = [...svg.querySelectorAll('line')].filter((l) => l.getBoundingClientRect().width > 100)
        return {
          scale: [matrix.a, matrix.d],
          plot: Math.max(...wide.map((l) => l.getBoundingClientRect().bottom)) - Math.min(...wide.map((l) => l.getBoundingClientRect().top)),
        }
      })
    await expect.poll(async () => (await drawn()).plot).toBeGreaterThanOrEqual(200)
    const { scale } = await drawn()
    expect(scale[0]).toBeCloseTo(scale[1]!, 5)
    expect(await page.locator('[data-tab-bar]').count()).toBe(composer ? 0 : 1)
  })
}

test.describe('with the cookie notice', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const width of [390, 800]) {
    test(`the notice sits above the bar at ${String(width)} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await cannedClass(page)
      await open(page)
      await expect(page.getByTestId('cookie-notice')).toBeVisible()
      await expect
        .poll(async () => {
          const notice = await box(page.getByTestId('cookie-notice'))
          return Math.round((await box(page.getByTestId('class-bar'))).y - notice.y - notice.height)
        })
        .toBe(width === 390 ? 0 : 16) // a bar right on top of it, or the corner card with its margin
      expect(await onScreen(page, step(page))).toBe(true)
    })
  }
})
