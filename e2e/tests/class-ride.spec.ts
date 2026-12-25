import { expect, test, type Locator, type Page } from '@playwright/test'
import { CLASS_ID, cannedClass } from './class-page-bar-helpers'
import { CODES } from './lang-url-helpers'

// Issue #1660, ADR 0043 section 4: the ride's one place and Rehearse, on a class answered by the browser.
// jsdom has no layout, no touch scrolling and no Web Audio, so only a browser can tell.

const PHONE = { width: 390, height: 844 }

const slider = (page: Page) => page.getByTestId('ride-seek').locator('input[type="range"]')
const light = (page: Page) => page.getByTestId('ride-light')
const rehearse = (page: Page) => page.getByTestId('ride-controls').getByRole('button').first()
const place = async (page: Page) => Number(await slider(page).inputValue())

async function open(page: Page, code = 'en'): Promise<void> {
  await page.goto(`/${code}/classes/${CLASS_ID}`)
  await expect(light(page)).toBeVisible()
  await expect(page.getByTestId('class-step').getByRole('button')).toBeEnabled()
}

/** Whole on the first screen: under the header and above the bar. */
async function onFirstScreen(page: Page, one: Locator): Promise<void> {
  const box = (await one.boundingBox())!
  const bar = (await page.getByTestId('class-bar').boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y)
}

for (const code of CODES) {
  test(`on a phone the title, the light, the ride and Rehearse are on the first screen in ${code}`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await cannedClass(page)
    await open(page, code)
    for (const one of [page.getByRole('heading', { level: 1 }), light(page), page.getByTestId('profile'), rehearse(page)]) {
      await onFirstScreen(page, one)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })
}

test('the light stands on its zone colour with ink text, and keeps its height as the place moves', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await cannedClass(page)
  await open(page)
  await expect(light(page)).toHaveCSS('color', 'rgb(20, 20, 20)')
  const zones = new Set<string>()
  const heights = new Set<number>()
  await slider(page).focus()
  for (let i = 0; i < 6; i += 1) {
    zones.add(await light(page).evaluate((e) => getComputedStyle(e).backgroundColor))
    heights.add((await light(page).boundingBox())!.height)
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(400)
  }
  expect(zones.size).toBeGreaterThan(1)
  expect([...heights]).toHaveLength(1)
})

test.describe('with a finger', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true })

  async function swipe(page: Page, dx: number, dy: number): Promise<void> {
    const box = (await page.getByTestId('ride-seek').boundingBox())!
    const from = { x: box.x + box.width * 0.3, y: box.y + box.height / 2 }
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', step: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: from.x + (dx * step) / 10, y: from.y + (dy * step) / 10 }],
      })
    await touch('touchStart', 0)
    for (let step = 1; step <= 10; step += 1) await touch('touchMove', step)
    await touch('touchEnd', 10)
    await cdp.detach()
  }

  test('up and down on the ride scrolls the page, sideways moves the place', async ({ page }) => {
    await cannedClass(page)
    await open(page)
    await swipe(page, 150, 0)
    await expect.poll(() => place(page)).toBeGreaterThan(600)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    const held = await place(page)
    await swipe(page, 0, -250)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50)
    expect(await place(page)).toBe(held)
  })

  test('a tap moves the place there', async ({ page }) => {
    await cannedClass(page)
    await open(page)
    const box = (await page.getByTestId('ride-seek').boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect.poll(() => place(page)).toBeGreaterThan(1100)
  })
})

test('Rehearse and the beat run without asking the server for anything, and stop when the place is taken', async ({ page }) => {
  await cannedClass(page)
  await open(page)
  await page.waitForLoadState('networkidle')
  const asked: string[] = []
  page.on('request', (request) => {
    // The browser fetches its own tab icon.
    if (!request.url().endsWith('/favicon.svg')) asked.push(request.url())
  })
  await rehearse(page).click()
  const beat = page.getByTestId('ride-controls').getByRole('button', { name: 'Hear the beat' })
  await beat.click()
  const stop = page.getByTestId('ride-controls').getByRole('button', { name: 'Stop the beat' })
  await expect(stop).toHaveAttribute('aria-pressed', 'true')
  await expect(slider(page)).toHaveAttribute('aria-valuetext', 'Rehearsing the class')
  const head = page.getByTestId('ride-head')
  const from = (await head.boundingBox())!.x
  await page.waitForTimeout(2000)
  expect((await head.boundingBox())!.x).toBeGreaterThan(from + 10)
  await expect(stop).toBeVisible()
  // A part's name takes the place: rehearsing stops.
  await page.getByRole('button', { name: 'Part 5', exact: true }).click()
  await expect(rehearse(page)).toHaveText('Rehearse')
  await expect(light(page)).toContainText('Part 5')
  await expect(page.getByRole('button', { name: 'Part 5', exact: true })).toHaveAttribute('aria-current', 'true')
  await stop.click()
  await expect(beat).toHaveAttribute('aria-pressed', 'false')
  expect(asked).toEqual([])
})

test('with reduced motion Rehearse steps from interval to interval', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await cannedClass(page)
  await open(page)
  await rehearse(page).click()
  await page.waitForTimeout(1000)
  await expect(page.getByTestId('ride-head')).toHaveAttribute('x', '0%')
  // The chart carries no `style` attribute (ADR 0030 and the CSP).
  expect(await page.locator('[data-testid="profile"] [style]').count()).toBe(0)
  await expect(page.getByTestId('ride-head')).toHaveAttribute('x', '5%', { timeout: 4000 })
  await rehearse(page).click()
  expect(await place(page)).toBe(120)
})

test('the classic class page has the same ride', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await cannedClass(page, { composer: false })
  await page.goto(`/en/classes/${CLASS_ID}`)
  await expect(light(page)).toContainText('Part 1')
  await page.getByRole('button', { name: 'Part 3', exact: true }).click()
  await expect(light(page)).toContainText('Part 3')
  await expect(light(page)).toBeInViewport()
  // The other tab takes the ride off the screen: the rehearsal stops.
  await rehearse(page).click()
  await expect(rehearse(page)).toHaveText('Pause')
  await page.getByRole('tab', { name: 'Chat' }).click()
  await page.getByRole('tab', { name: 'Class' }).click()
  await expect(rehearse(page)).toHaveText('Rehearse')
})

test("on a phone the classic header is short: its actions are in the menu, and the ride starts on the first screen", async ({ page }) => {
  await page.setViewportSize(PHONE)
  await cannedClass(page, { composer: false })
  await page.goto(`/en/classes/${CLASS_ID}`)
  await expect(light(page)).toBeVisible()
  const header = page.getByTestId('class-header')
  await expect(header.getByText('Your class')).toHaveCount(0)
  await expect(header.getByTestId('saved-state')).toHaveCount(0)
  const tabBar = (await page.getByRole('group', { name: 'Save' }).boundingBox())!
  const ride = (await page.getByTestId('profile').boundingBox())!
  const stage = (await light(page).boundingBox())!
  expect(stage.y + stage.height).toBeLessThanOrEqual(tabBar.y)
  expect(ride.y + 100).toBeLessThanOrEqual(tabBar.y)
  await header.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(page.getByRole('dialog', { name: 'Duplicate this class' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(header.getByRole('button', { name: 'More actions' })).toBeFocused()
})

test('on a phone a long title gets smaller before it wraps, and a long cue is cut after two lines', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await cannedClass(page)
  await open(page)
  const title = page.getByRole('heading', { level: 1 })
  const size = () => title.evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize))
  const lines = () => title.evaluate((e) => Math.round(e.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(e).lineHeight)))
  const usual = await size()
  for (const text of ['Thursday Hill Challenge', 'Sunday morning long endurance']) {
    await title.evaluate((e, value) => {
      e.textContent = value
      e.parentElement!.style.setProperty('--cb-title-chars', String(value.length))
    }, text)
    expect(await lines(), text).toBe(1)
    expect(await size()).toBeGreaterThanOrEqual(24)
  }
  expect(await size()).toBeLessThan(usual)
  const cue = light(page).locator('p.grid').nth(1)
  const short = (await cue.boundingBox())!.height
  await cue.evaluate((e) => {
    const long = 'Keep the shoulders soft and the elbows light while the resistance climbs. '.repeat(4)
    e.setAttribute('data-widest', long)
    e.querySelector('span')!.textContent = long
  })
  expect((await cue.boundingBox())!.height).toBeLessThanOrEqual(short * 2 + 1)
})

for (const composer of [true, false]) {
  test(`the send's confirmation keeps the focus it takes from the menu (${composer ? 'composer' : 'classic'} class page)`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    // The composer page's send is offered once no job is open: the song list is left out.
    await cannedClass(page, { composer, player: true, asksMusic: composer })
    await page.goto(`/en/classes/${CLASS_ID}`)
    await expect(light(page)).toBeVisible()
    const menu = page.getByRole('button', { name: composer ? 'More' : 'More actions', exact: true })
    const confirmation = page.getByRole('group', { name: 'Send to classbeat-player' })
    // The first time the confirmation's code is still loading, so the second is the one that counts.
    for (let round = 0; round < 3; round += 1) {
      await menu.click()
      await page.getByRole('menuitem', { name: /^Send to / }).click()
      await expect(confirmation).toBeVisible()
      await page.waitForTimeout(300)
      await expect(confirmation, `round ${String(round)}`).toBeFocused()
      await confirmation.getByRole('button', { name: 'Cancel' }).click()
      await expect(confirmation).toHaveCount(0)
    }
  })
}

test('with reduced motion a part name jumps to the ride', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await cannedClass(page)
  await open(page)
  await page.getByRole('button', { name: 'Part 8' }).scrollIntoViewIfNeeded()
  const before = await page.evaluate(() => window.scrollY)
  // Read in the same task as the press: a glide would not have moved yet.
  const after = await page.getByRole('button', { name: 'Part 8' }).evaluate((button: HTMLElement) => {
    button.click()
    return new Promise<number>((done) => requestAnimationFrame(() => done(window.scrollY)))
  })
  expect(before - after).toBeGreaterThan(200)
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => window.scrollY)).toBe(after)
})

for (const tab of ['Class', 'Chat']) {
  test(`Change songs from the menu puts the focus in its panel, from the ${tab} tab`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await cannedClass(page, { composer: false, songs: true })
    await page.goto(`/en/classes/${CLASS_ID}`)
    await expect(light(page)).toBeVisible()
    await page.getByRole('tab', { name: tab }).click()
    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Change songs' }).click()
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.activeElement?.closest('#change-songs') !== null)).toBe(true)
  })
}
