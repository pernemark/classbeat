import { expect, test, type Page } from '@playwright/test'
import { CLASS_ID, cannedClass, interval } from './class-page-bar-helpers'
import { editableClass } from './class-parts-helpers'
import { openEditor } from './editor-canned'

// #1658: a short part keeps its zone colour on the smallest phone. jsdom has no layout, so only a
// browser can count what is left of it after every line that is drawn over it.

type Pixel = [red: number, green: number, blue: number]

/** One row of pixels of the page. */
async function row(page: Page, at: { x: number; y: number; width: number }): Promise<Pixel[]> {
  const png = await page.screenshot({ clip: { x: Math.floor(at.x), y: Math.round(at.y), width: Math.ceil(at.width), height: 1 }, animations: 'disabled' })
  // Read on a blank page: the site's own policy refuses `data:` pictures.
  const blank = await page.context().newPage()
  const pixels = await blank.evaluate(async (source) => {
    const image = new Image()
    image.src = `data:image/png;base64,${source}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const data = context.getImageData(0, 0, image.width, 1).data
    return Array.from({ length: image.width }, (_, i) => [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!])
  }, png.toString('base64'))
  await blank.close()
  return pixels as Pixel[]
}

/** Until the page has not scrolled for 20 frames. */
async function pageStill(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let last = window.scrollY
        let still = 0
        const look = () => {
          still = window.scrollY === last ? still + 1 : 0
          last = window.scrollY
          if (still >= 20) done()
          else requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      }),
  )
}

/** Ten times 1 min hard (zone 6, red) and 1 min easy: the peaks are about 4 px wide at 320. */
const SPRINTS = [
  { name: 'Sprints', kind: 'main', intervals: Array.from({ length: 10 }, () => [interval(60, 6), interval(60, 2)]).flat() },
  { name: 'Steady', kind: 'main', intervals: [interval(2400, 2)] },
]

/** 5 min of zone 4 in 15 s parts, about 1.3 px each at 320, then 5 min of it in one part: [zone, seconds]. */
const EFFORTS: [number, number][] = [[2, 1050], ...Array.from({ length: 20 }, (): [number, number] => [4, 15]), [4, 300], [1, 1050]]

for (const theme of ['dark', 'light']) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 })
      await page.addInitScript((chosen) => {
        window.localStorage.setItem('cb-theme', chosen)
      }, theme)
    })

    test("a 1 min sprint shows at least 3 px of red at 320 px: on the class page, and in the editor's read-only chart also when it is chosen", async ({ page }) => {
      await cannedClass(page, { segments: SPRINTS })
      const peak = page.locator('svg.profile-plot path.ride-bar[data-zone="6"]').nth(4)
      // A class page's chart moves the ride's place and chooses no part (#1660). The chart that still
      // chooses one is the editor's read-only picture, which a class with an open job gets.
      for (const chosen of [false, true]) {
        await page.goto(`/en/classes/${CLASS_ID}${chosen ? '/edit' : ''}`)
        await peak.scrollIntoViewIfNeeded()
        if (chosen) {
          await peak.click()
          await expect(page.getByTestId('profile-chosen')).toBeVisible()
        }
        const box = (await peak.boundingBox())!
        // A fifth of the way down (above its easier neighbours) and near its foot (between them).
        for (const share of [0.2, 0.9]) {
          const pixels = await row(page, { x: box.x - 2, y: box.y + box.height * share, width: box.width + 4 })
          // #f0483c, with room for the blending at its two edges.
          const red = pixels.filter(([r, g, b]) => r > 190 && g < 150 && b < 150).length
          expect(red, `red px in a peak ${box.width.toFixed(1)} px wide, chosen: ${String(chosen)}`).toBeGreaterThanOrEqual(3)
        }
        if (!chosen) {
          // The place's line may cover so short a part (ADR 0043 section 2): the light says its zone.
          await page.getByRole('slider').focus()
          for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowRight')
          await expect(page.getByTestId('ride-light')).toHaveAttribute('data-zone', '6')
          await expect(page.getByTestId('ride-light')).toContainText('Zone 6')
        }
      }
    })

    test('the dotted ride from before a change leaves a short part its red', async ({ page }) => {
      // One long part before the sprints of the same name: 30 s more of it moves each of them by half its length.
      await editableClass(page, {
        segments: [
          { name: 'Set', kind: 'main', intervals: [interval(900, 3), ...SPRINTS[0]!.intervals] },
          { name: 'Steady', kind: 'cooldown', intervals: [interval(1500, 2)] },
        ],
      })
      await page.goto(`/en/classes/${CLASS_ID}`)
      await page.getByRole('button', { name: 'Set: 30 seconds longer' }).click()
      await expect(page.getByTestId('ride-ghost').first()).toBeAttached()
      // The message under the controls scrolls itself clear of the bar: measure once the page is still again.
      await expect(page.getByTestId('part-outcome')).toBeVisible()
      await pageStill(page)
      const peak = page.locator('svg.profile-plot path.ride-bar[data-zone="6"]').nth(4)
      await peak.evaluate((bar) => {
        bar.scrollIntoView({ block: 'center', behavior: 'instant' })
      })
      const box = (await peak.boundingBox())!
      for (const share of [0.2, 0.9]) {
        const pixels = await row(page, { x: box.x - 2, y: box.y + box.height * share, width: box.width + 4 })
        await expect(page.getByTestId('ride-ghost').first()).toBeAttached() // still there when it was read
        const red = pixels.filter(([r, g, b]) => r > 190 && g < 150 && b < 150).length
        expect(red, `red px in a peak ${box.width.toFixed(1)} px wide`).toBeGreaterThanOrEqual(3)
      }
    })

    for (const place of ['class chart', 'editor'] as const) {
      test(`short neighbours of one zone show its colour at 320 px, ${place}`, async ({ page }) => {
        if (place === 'editor') await openEditor(page, EFFORTS.map(([, sec]) => sec), EFFORTS.map(([zone]) => zone))
        else {
          await cannedClass(page, { segments: [{ name: 'Ride', kind: 'main', intervals: EFFORTS.map(([zone, sec]) => interval(sec, zone)) }] })
          await page.goto(`/en/classes/${CLASS_ID}`)
        }
        const bars = page.locator(place === 'editor' ? '[data-testid="editor-timeline"] .ride-bar' : 'svg.profile-plot .ride-bar')
        await expect(bars).toHaveCount(EFFORTS.length)
        await bars.first().scrollIntoViewIfNeeded()
        const [first, last, whole] = [(await bars.nth(1).boundingBox())!, (await bars.nth(20).boundingBox())!, (await bars.nth(21).boundingBox())!]
        const y = whole.y + whole.height * 0.7
        const [zone] = await row(page, { x: whole.x + whole.width / 2, y, width: 1 })
        const [ground] = await row(page, { x: whole.x + whole.width / 2, y: whole.y - 12, width: 1 })
        expect(zone, 'the zone 4 colour').toEqual([249, 223, 74])
        const pixels = await row(page, { x: first.x + 1, y, width: last.x + last.width - first.x - 2 })
        // How far each pixel is from the ground to the zone's colour, by the channel that differs most.
        const channel = [0, 1, 2].sort((a, b) => Math.abs(zone![b]! - ground![b]!) - Math.abs(zone![a]! - ground![a]!))[0]!
        const share = pixels.map((p) => (p[channel]! - ground![channel]!) / (zone![channel]! - ground![channel]!))
        // Nothing lies over these parts. What is left is the blending where two of them share a pixel.
        expect(share.reduce((sum, one) => sum + one, 0) / share.length, `parts ${first.width.toFixed(1)} px wide`).toBeGreaterThan(0.8)
        expect(Math.min(...share), 'the palest pixel').toBeGreaterThan(0.5)
      })
    }
  })
}
