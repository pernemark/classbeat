import { expect, test, type Page } from '@playwright/test'
import { CLASS_ID, cannedClass } from './class-page-bar-helpers'
import { editableClass } from './class-parts-helpers'
import { CODES } from './lang-url-helpers'

// Issue #1661, ADR 0043 section 4: the controls under the ride, on a class answered by the browser. The rules
// are in the unit tests; only a browser can tell what is on the screen and what lies over what.

const PHONE = { width: 390, height: 844 }
const controls = (page: Page) => page.getByTestId('part-controls')
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function open(page: Page, code = 'en', part = 'Part 4'): Promise<void> {
  await page.goto(`/${code}/classes/${CLASS_ID}`)
  await expect(controls(page)).toBeVisible()
  await page.getByRole('button', { name: part, exact: true }).click()
}

for (const composer of [true, false]) {
  test(`one press is one revision and one undo, with the old ride dotted behind (composer: ${String(composer)})`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    const state = await editableClass(page, { composer, saved: true })
    await open(page)
    await page.getByRole('button', { name: 'Part 4: one zone harder' }).click()
    await expect(page.getByTestId('part-outcome')).toContainText('Part 4 is one zone harder. MOWL has the earlier version until you update it.')
    await expect(page.getByTestId('ride-ghost')).toBeVisible()
    // Nothing on the ride is styled inline: the site's policy refuses it.
    await expect(page.locator('[data-testid="profile"] [style]')).toHaveCount(0)
    expect(state.writes).toHaveLength(1)
    // The message stands under the controls and covers none of them.
    const undo = page.getByRole('button', { name: 'Undo' })
    // Both in one reading: the page may still be gliding to the message.
    const gap = await undo.evaluate((button) => button.getBoundingClientRect().top - button.closest('[data-testid="part-controls"]')!.querySelector('[role="group"]')!.getBoundingClientRect().bottom)
    expect(gap).toBeGreaterThanOrEqual(0)
    await expect(page.getByTestId('ride-ghost')).toHaveCount(0, { timeout: 10_000 })
    await expect(undo).toBeVisible()
    await undo.click()
    await expect(page.getByTestId('part-outcome')).toContainText('Undone')
    expect([state.writes.length, state.current]).toEqual([2, 0])
  })
}

/** Presses at the bar, sees that Undo comes clear of it, and that a press with nothing covered moves nothing. */
async function pressAtTheBar(page: Page, size: typeof PHONE, composer: boolean, held = false): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(size)
  await editableClass(page, { composer, saved: true })
  await open(page)
  // A held timeline is a page that reads its layout in the same frame as it changed: a transition, however
  // short, still shows the old value then (the state chip's edge above the message, 2 px: issue #1701).
  const frames = held ? await page.context().newCDPSession(page) : null
  await frames?.send('Animation.enable')
  await frames?.send('Animation.setPlaybackRate', { playbackRate: 0 })
  const pressed = page.getByRole('button', { name: 'Part 4: one zone harder' })
  // As low as it can stand and still be pressed: right above the bar, with its message under the bar.
  const barTop = () =>
    page.evaluate(() =>
      Math.min(
        ...[...document.querySelectorAll('[data-class-bar], [data-bottom-bar], [data-tab-bar]')]
          .filter((bar) => getComputedStyle(bar).position === 'fixed')
          .map((bar) => bar.getBoundingClientRect().top),
      ),
    )
  const top = await barTop()
  await pressed.evaluate((button, bar) => {
    window.scrollBy({ top: button.getBoundingClientRect().bottom - bar + 4, behavior: 'instant' })
  }, top)
  const before = await page.evaluate(() => window.scrollY)
  await pressed.focus()
  await page.keyboard.press('Enter')
  const undo = page.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeVisible()
  await expect.poll(async () => (await barTop()) - ((await undo.boundingBox())!.y + (await undo.boundingBox())!.height)).toBeGreaterThanOrEqual(0)
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(before)
  await expect(pressed).toBeFocused()
  // Where nothing covers it the page stays still.
  const rest = await page.evaluate(() => window.scrollY)
  // The next frame: whatever still moved, moves now.
  await frames?.send('Animation.setPlaybackRate', { playbackRate: 1 })
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.getByRole('button', { name: 'Part 4: one zone easier' }).press('Enter')
  await expect(page.getByTestId('part-effort')).toContainText('Zone 5')
  await expect(page.getByTestId('part-outcome')).toContainText('one zone easier')
  expect(await page.evaluate(() => window.scrollY)).toBe(rest)
}

for (const size of [PHONE, { width: 320, height: 568 }]) {
  for (const composer of [true, false]) {
    test(`after a press Undo is wholly above the bar, at ${String(size.width)}x${String(size.height)} (composer: ${String(composer)})`, async ({ page }) => {
      await pressAtTheBar(page, size, composer)
    })
  }
}

test('after a press Undo is wholly above the bar, when the message comes in the same frame as a change over it', async ({ page }) => {
  await pressAtTheBar(page, { width: 320, height: 568 }, true, true)
})

test.describe('the first wish on a small phone', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true })
  test('its note never covers the pressed button, and a second tap in the same place approves nothing', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await cannedClass(page)
    await open(page)
    const pressed = page.getByRole('button', { name: 'Part 4: one zone harder' })
    // As low as it can stand and be tapped: right above the bar.
    await pressed.evaluate((button) => {
      window.scrollBy({ top: button.getBoundingClientRect().bottom - document.querySelector('[data-class-bar]')!.getBoundingClientRect().top + 4, behavior: 'instant' })
    })
    const box = (await pressed.boundingBox())!
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await page.touchscreen.tap(at.x, at.y)
    await expect(page.getByTestId('class-step').getByTestId('unsent-wish')).toBeVisible()
    await expect
      .poll(() => pressed.evaluate((button) => document.querySelector('[data-class-bar]')!.getBoundingClientRect().top - button.getBoundingClientRect().bottom))
      .toBeGreaterThanOrEqual(0)
    await expect(pressed).toBeFocused()
    const hit = await page.evaluate(({ x, y }) => {
      const control = document.elementFromPoint(x, y)?.closest('button, a, input, textarea')
      return control?.getAttribute('aria-label') ?? control?.textContent ?? null
    }, at)
    expect([null, 'Part 4: one zone harder']).toContain(hit)
    await page.touchscreen.tap(at.x, at.y)
    await expect(page.getByTestId('approve-sheet')).toHaveCount(0)
  })
})

test('quick presses are stored one after the other, and the keyboard keeps its place', async ({ page }) => {
  const state = await editableClass(page)
  await open(page)
  const longer = page.getByRole('button', { name: 'Part 4: 30 seconds longer' })
  await longer.focus()
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Enter')
  await expect(page.getByTestId('part-outcome')).toContainText('Part 4 is 30 seconds longer. Part 5 takes the difference')
  await expect(page.getByTestId('part-length')).toContainText('6:30')
  await expect(longer).toBeFocused()
  const bases = state.writes.map((w) => (w.body as { base_revision_id: string }).base_revision_id)
  expect([bases.length, new Set(bases).size, state.current]).toEqual([3, 3, 3])
})

test('the last part rolls the length of the class, and a refusal offers the chat', async ({ page }) => {
  const state = await editableClass(page, { composer: true })
  await open(page, 'en', 'Part 8')
  await page.getByRole('button', { name: 'Part 8: 30 seconds longer' }).click()
  await expect(page.getByTestId('part-outcome')).toContainText('The class is now 40:30.')
  state.refuse = 'class_length_out_of_tolerance'
  await page.getByRole('button', { name: 'Part 8: 30 seconds longer' }).click()
  await expect(page.getByRole('alert')).toContainText('Songs play whole')
  await page.getByRole('button', { name: 'Ask for it in the chat' }).click()
  await expect(page.locator('#cw-message')).toHaveValue('Part 8: 30 seconds longer.')
  expect(state.writes).toHaveLength(2)
})

for (const code of CODES) {
  test(`before the approval a press is a sentence in the message box, in ${code}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await cannedClass(page)
    const sent: string[] = []
    page.on('request', (request) => {
      if (request.method() !== 'GET') sent.push(request.url())
    })
    await open(page, code)
    const buttons = controls(page).getByRole('group').getByRole('button')
    await expect(buttons).toHaveCount(6) // two pairs, the position and the song
    await buttons.nth(1).click()
    await buttons.nth(3).click()
    await expect(page.locator('#cw-message')).toHaveValue(/^Part 4: 30 .+, .+\.$/)
    await expect(page.getByTestId('class-step').getByTestId('unsent-wish')).toBeInViewport()
    expect(await sideways(page)).toBeLessThanOrEqual(0)
    for (const button of await buttons.all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect(sent).toEqual([])
  })
}
