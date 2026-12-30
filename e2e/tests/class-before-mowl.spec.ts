import { expect, test, type Page } from '@playwright/test'
import { CLASS_ID, cannedClass } from './class-page-bar-helpers'

// A sketch begun without MOWL (ADR 0043 section 6, issue #1664): the class asks for MOWL in the place of its
// next step, waits meanwhile, and looks for songs only when that is pressed. The API is canned.

const step = (page: Page) => page.getByTestId('class-step')

async function open(page: Page, mowl: boolean) {
  const begunWithout = { mowl, searches: 0 }
  await cannedClass(page, { begunWithout })
  await page.goto(`/en/classes/${CLASS_ID}`)
  await expect(step(page).getByRole('button', { name: mowl ? 'Find songs' : 'Connect MOWL' })).toBeVisible()
  return begunWithout
}

for (const [width, height] of [[390, 844], [1280, 800]] as const) {
  test(`MOWL is connected on the class page, and only the press after it finds songs, at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const state = await open(page, false)
    const wish = page.getByRole('textbox')
    await wish.fill('A longer warm-up')
    await step(page).getByRole('button', { name: 'Connect MOWL' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('input[type=email]').fill('ann@example.test')
    await dialog.locator('input[type=password]').fill('invented')
    await page.keyboard.press('Enter')
    const find = step(page).getByRole('button', { name: 'Find songs' })
    await expect(find).toBeFocused()
    await expect(wish).toHaveValue('A longer warm-up')
    expect(new URL(page.url()).pathname).toBe(`/en/classes/${CLASS_ID}`)
    await page.reload()
    await expect(find).toBeVisible()
    expect(state.searches).toBe(0)
    await find.click()
    await expect.poll(() => state.searches).toBe(1)
  })
}

test.describe('the first wish on a small phone', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true })
  test('its note stays off the pressed button, and a second tap in the same place finds no songs', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const state = await open(page, true)
    await page.getByRole('button', { name: 'Part 4', exact: true }).click()
    const pressed = page.getByRole('button', { name: 'Part 4: one zone harder' })
    const underBar = (button: Element) => document.querySelector('[data-class-bar]')!.getBoundingClientRect().top - button.getBoundingClientRect().bottom
    // As low as it can stand and be tapped: right above the bar.
    await pressed.evaluate((button) => {
      window.scrollBy({ top: button.getBoundingClientRect().bottom - document.querySelector('[data-class-bar]')!.getBoundingClientRect().top + 4, behavior: 'instant' })
    })
    const box = (await pressed.boundingBox())!
    const at = [box.x + box.width / 2, box.y + box.height / 2] as const
    await page.touchscreen.tap(...at)
    await expect(step(page).getByTestId('unsent-wish')).toBeVisible()
    await expect.poll(() => pressed.evaluate(underBar)).toBeGreaterThanOrEqual(0)
    await page.touchscreen.tap(...at)
    await expect(step(page).getByRole('button', { name: 'Find songs' })).toBeVisible()
    expect(state.searches).toBe(0)
  })
})
