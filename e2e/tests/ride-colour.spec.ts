import { expect, test } from '@playwright/test'
import { CLASS_ID, cannedClass, interval } from './class-page-bar-helpers'

// #1658: a short sprint keeps its zone colour on the smallest phone. jsdom has no layout, so only a
// browser can count what is left of a peak after the ink and the casing under it.

/** Ten times 1 min hard (zone 6, red) and 1 min easy: the peaks are about 4 px wide at 320. */
const SPRINTS = [
  { name: 'Sprints', kind: 'main', intervals: Array.from({ length: 10 }, () => [interval(60, 6), interval(60, 2)]).flat() },
  { name: 'Steady', kind: 'main', intervals: [interval(2400, 2)] },
]

for (const theme of ['dark', 'light']) {
  test(`a 1 min sprint shows at least 3 px of red at 320 px, ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.addInitScript((chosen) => {
      window.localStorage.setItem('cb-theme', chosen)
    }, theme)
    await cannedClass(page, { segments: SPRINTS })
    await page.goto(`/en/classes/${CLASS_ID}`)
    const peak = page.locator('svg.profile-plot path.ride-bar[data-zone="6"]').nth(4)
    await peak.scrollIntoViewIfNeeded()
    const box = (await peak.boundingBox())!
    // One row of pixels across the peak, a fifth of the way down: well above its easier neighbours.
    const row = await page.screenshot({
      clip: { x: Math.floor(box.x) - 2, y: Math.round(box.y + box.height / 5), width: Math.ceil(box.width) + 4, height: 1 },
      animations: 'disabled',
    })
    // Read on a blank page: the site's own policy refuses `data:` pictures.
    const blank = await page.context().newPage()
    const red = await blank.evaluate(async (png) => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const data = context.getImageData(0, 0, image.width, 1).data
      let found = 0
      // #f0483c, with room for the blending at its two edges.
      for (let i = 0; i < data.length; i += 4) if (data[i]! > 190 && data[i + 1]! < 150 && data[i + 2]! < 150) found++
      return found
    }, row.toString('base64'))
    expect(red, `red px in a peak ${box.width.toFixed(1)} px wide`).toBeGreaterThanOrEqual(3)
  })
}
