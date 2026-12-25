import { expect, test, type Locator, type Page } from '@playwright/test'
import { openEditor } from './editor-canned'

// The grips on the editor's boundaries (#1658): the grip you press is the boundary that moves, also
// when boundaries stand a few px apart. Only a browser has a layout and a hit test.

/** The screen widths, and block lengths in seconds that put boundaries about 4 px apart there. */
const WIDTHS = [
  { width: 320, short: 60 },
  { width: 390, short: 45 },
  { width: 1280, short: 15 },
]

/** An hour or so: a boundary near each end, and four short blocks in the middle. */
const lengths = (short: number) => [30, 1500, short, short, short, short, 1800, 30]

const sliders = (page: Page) => page.getByTestId('editor-timeline').getByRole('slider')

async function centre(part: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = (await part.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height }
}

/** Presses at a point, goes `dx` sideways and lets go. */
async function drag(page: Page, at: { x: number; y: number }, dx: number): Promise<void> {
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + dx / 2, at.y, { steps: 3 })
  await page.mouse.move(at.x + dx, at.y, { steps: 3 })
  await page.mouse.up()
}

for (const { width, short } of WIDTHS) {
  test.describe(`at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('each grip moves its own boundary, also past its neighbours', async ({ page }) => {
      const sent = await openEditor(page, lengths(short))
      const all = sliders(page)
      await expect(all).toHaveCount(7)
      await all.first().scrollIntoViewIfNeeded()
      const xs = await Promise.all((await all.all()).map(async (one) => (await centre(one.locator('[data-grip]'))).x))
      expect(xs[3]! - xs[2]!, 'the boundaries are not close').toBeLessThan(6)
      for (let i = 0; i < 7; i++) {
        // 40 px is past several neighbours: the drag stops short of the next one and stays this one's.
        for (const dx of [40, -40]) {
          const before = sent.length
          await drag(page, await centre(all.nth(i).locator('[data-grip]')), dx)
          await expect.poll(() => sent.length, `boundary ${String(i)}, ${String(dx)} px: no edit`).toBe(before + 1)
          expect(sent.at(-1), `boundary ${String(i)}, ${String(dx)} px`).toMatchObject({ op: 'drag', block: i })
          expect(Math.sign(sent.at(-1)!.delta_sec)).toBe(Math.sign(dx))
          await expect(all).toHaveCount(7) // the page is no longer busy
        }
      }
    })

    test('a boundary with room, also one at an end, has a 44 px target', async ({ page }) => {
      const sent = await openEditor(page, [30, 1500, 1500, 30])
      const all = sliders(page)
      await expect(all).toHaveCount(3)
      await all.first().scrollIntoViewIfNeeded()
      for (let i = 0; i < 3; i++) {
        for (const [dx, dy] of [[-20, -20], [20, 20]] as const) {
          const before = sent.length
          const target = await centre(all.nth(i).locator('[data-press]'))
          expect(target.width).toBeCloseTo(44, 0)
          expect(target.height).toBeCloseTo(44, 0)
          await drag(page, { x: target.x + dx, y: target.y + dy }, i === 0 ? 30 : -30)
          await expect.poll(() => sent.length, `boundary ${String(i)}, pressed ${String(dx)} px off`).toBe(before + 1)
          expect(sent.at(-1)!.block).toBe(i)
          await expect(all).toHaveCount(3)
        }
      }
    })
  })
}

test.describe('with a finger at 320 px', () => {
  test.use({ viewport: { width: 320, height: 900 }, hasTouch: true, isMobile: true })

  test('each grip drags its own boundary, and a second finger changes nothing', async ({ page }) => {
    const sent = await openEditor(page, lengths(60))
    const all = sliders(page)
    await expect(all).toHaveCount(7)
    await all.first().scrollIntoViewIfNeeded()
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: string, points: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points })
    for (let i = 0; i < 7; i++) {
      const before = sent.length
      const { x, y } = await centre(all.nth(i).locator('[data-grip]'))
      const other = await centre(all.nth(i === 0 ? 6 : 0).locator('[data-grip]'))
      await touch('touchStart', [{ x, y, id: 1 }])
      for (const dx of [10, 20, 30]) await touch('touchMove', [{ x: x + dx, y, id: 1 }])
      const second = { x: other.x, y: other.y, id: 2 }
      await touch('touchStart', [{ x: x + 30, y, id: 1 }, second])
      await touch('touchMove', [{ x: x + 34, y, id: 1 }, second])
      await touch('touchEnd', [])
      await expect.poll(() => sent.length, `boundary ${String(i)}: no edit`).toBe(before + 1)
      expect(sent.at(-1)).toMatchObject({ op: 'drag', block: i })
      await expect(all).toHaveCount(7)
    }
  })
})

test.describe('with a pen and a finger', () => {
  test.use({ viewport: { width: 390, height: 900 }, hasTouch: true })

  test('a tap with the finger on another grip leaves the pen its drag', async ({ page }) => {
    const sent = await openEditor(page, [600, 600, 600])
    const all = sliders(page)
    await expect(all).toHaveCount(2)
    await all.first().scrollIntoViewIfNeeded()
    const [one, other] = [await centre(all.nth(0).locator('[data-grip]')), await centre(all.nth(1).locator('[data-grip]'))]
    const cdp = await page.context().newCDPSession(page)
    const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', dx: number) =>
      cdp.send('Input.dispatchMouseEvent', { type, x: one.x + dx, y: one.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen' })
    await pen('mousePressed', 0)
    await pen('mouseMoved', 15)
    await page.touchscreen.tap(other.x, other.y)
    await pen('mouseMoved', 30)
    await pen('mouseReleased', 30)
    await expect.poll(() => sent.length).toBe(1)
    expect(sent[0]).toMatchObject({ op: 'drag', block: 0 })
    expect(sent[0]!.delta_sec).toBeGreaterThan(100)
  })
})

test.describe('boundaries under 1 px apart, at 320 px', () => {
  test.use({ viewport: { width: 320, height: 900 } })

  test('move by the keyboard and by the seconds field', async ({ page }) => {
    const sent = await openEditor(page, [1700, 10, 10, 10, 1800])
    const all = sliders(page)
    await expect(all).toHaveCount(4)
    for (let i = 0; i < 4; i++) {
      await all.nth(i).focus()
      for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter']) await page.keyboard.press(key)
      await expect.poll(() => sent.at(-1)).toEqual({ op: 'drag', block: i, delta_sec: 3 })
      await expect(all).toHaveCount(4)
      await page.getByTestId('block-list').getByRole('button').nth(i).click()
      await page.getByLabel('Move the end by (seconds)').fill('-2')
      await page.getByRole('button', { name: 'Move the end' }).click()
      await expect.poll(() => sent.at(-1)).toEqual({ op: 'drag', block: i, delta_sec: -2 })
      await expect(all).toHaveCount(4)
    }
    expect(sent).toHaveLength(8)
  })
})

test('the playing cursor on a boundary does not take its press', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 })
  const sent = await openEditor(page, [1800, 1800])
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByText(/audio preview is not available here/)).toBeVisible()
  await page.getByTestId('editor-timeline').getByRole('button', { name: /^Song 2/ }).click()
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-cursor-ms', /^180\d{4}$/)
  const at = await centre(sliders(page).locator('[data-grip]'))
  const cursor = await centre(page.getByTestId('cursor'))
  expect(Math.abs(cursor.x - at.x), 'the cursor is not on the grip').toBeLessThan(1)
  await drag(page, { x: cursor.x, y: at.y }, 30)
  await expect.poll(() => sent.at(-1)).toMatchObject({ op: 'drag', block: 0 })
})

for (const forcedColors of ['none', 'active'] as const) {
  test(`a grip with keyboard focus shows one ring, round the grip (forced colours: ${forcedColors})`, async ({ page }) => {
    await page.emulateMedia({ forcedColors })
    await openEditor(page, [600, 600])
    const slider = sliders(page)
    const look = () =>
      slider.evaluate((el) => {
        const ring = getComputedStyle(el.querySelector('[data-ring]')!)
        return { outline: getComputedStyle(el).outlineStyle, shown: ring.opacity, colour: ring.stroke, ground: getComputedStyle(el.closest('svg')!).backgroundColor }
      })
    expect((await look()).shown).toBe('0')
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    const seen = await look()
    expect(seen.outline, 'a second ring, round the whole slider').toBe('none')
    expect(seen.shown).toBe('1')
    expect(seen.colour).not.toBe('none')
    expect(seen.colour).not.toBe(seen.ground)
    if (forcedColors === 'active') {
      const highlight = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('div'))
        probe.style.color = 'Highlight'
        return getComputedStyle(probe).color
      })
      expect(seen.colour).toBe(highlight)
    }
    const [grip, ring] = [await centre(slider.locator('[data-grip]')), await centre(slider.locator('[data-ring]'))]
    expect(Math.abs(grip.x - ring.x)).toBeLessThan(1)
    expect(ring.width).toBeLessThan(30)
  })
}
