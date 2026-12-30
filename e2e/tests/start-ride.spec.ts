import { expect, test, type Page } from '@playwright/test'
import { CODES } from './lang-url-helpers'
import { canned } from './start-page'

// #1662, ADR 0043 section 5: the ride draws itself under the form of /classes/new. The API is answered by
// the browser, as in class-ride.spec.ts: the page, its styles and its languages are the real ones. jsdom
// has no layout, no native undo and no frames, so only a browser can tell.

const PHONE = { width: 390, height: 844 }

const WORDS: Record<string, string> = {
  en: '45 minutes with sprints and two climbs, hard',
  sv: '45 minuter med sprintar och två klättringar, hårt',
  da: 'Et hold på 45 minutter med sprints og to stigninger, hårdt',
}

const box = (page: Page) => page.locator('form textarea')
const start = (page: Page) => page.locator('form button[type="submit"]')
const ride = (page: Page) => page.getByTestId('start-ride').locator('svg[role="img"]')

async function open(page: Page, code: string): Promise<void> {
  await page.goto(`/${code}/classes/new`)
  await expect(page.getByTestId('plan-length')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

for (const composer of [true, false]) {
  const flow = composer ? 'composer' : 'classic'
  for (const code of CODES) {
    test(`${flow}, ${code}: the button and the ride's top are on the first phone screen as the words are read`, async ({ page }) => {
      await page.setViewportSize(PHONE)
      await canned(page, composer)
      await open(page, code)
      for (const words of ['', WORDS[code]!]) {
        await box(page).fill(words)
        if (words !== '') await expect(page.getByTestId('music-ask')).toBeVisible()
        await expect
          .poll(async () => (await start(page).boundingBox())!.y + (await start(page).boundingBox())!.height)
          .toBeLessThanOrEqual(PHONE.height)
        expect((await ride(page).boundingBox())!.y, `the ride's top with "${words}"`).toBeLessThan(PHONE.height - 40)
        expect(await page.evaluate(() => window.scrollY)).toBe(0)
      }
      await page.setViewportSize({ width: 320, height: 640 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    })
  }
}

// ADR 0038 section 10.1, the note of 2026-12-25: at 1280 x 800 the words, what was read, Start and the whole
// ride are on the first screen, with 16 px to spare; the rest may scroll.
for (const composer of [true, false]) {
  const flow = composer ? 'composer' : 'classic'
  for (const code of CODES) {
    test(`${flow}, ${code}: at 1280 x 800 the words, the chips, the button and the whole ride are on the first screen`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 })
      await canned(page, composer)
      await open(page, code)
      // the last one asks for more than the plan allows, which adds its notice above the ride
      for (const words of ['', WORDS[code]!, WORDS[code]!.replace('45', '120')]) {
        await box(page).fill(words)
        if (words !== '') await expect(page.getByTestId('music-ask')).toBeVisible()
        for (const one of [box(page), page.getByTestId('read-words'), start(page), ride(page)]) {
          await expect
            .poll(async () => {
              const at = (await one.boundingBox())!
              return at.y + at.height
            })
            .toBeLessThanOrEqual(800 - 16)
        }
        expect(await page.evaluate(() => window.scrollY)).toBe(0)
      }
    })
  }
}

test('the shape changes within 100 ms of a key and moves there; under reduced motion it is there at once', async ({ page }) => {
  await canned(page, true)
  for (const motion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion: motion })
    await open(page, 'en')
    const waits: number[] = []
    const moves: number[] = []
    // The best of five keys: the time the page needs, not what else the runner is doing.
    for (let key = 0; key < 5; key += 1) {
      await box(page).fill('45 minutes, 3 climbs')
      await page.waitForTimeout(600)
      const seen = await page.evaluate(async () => {
        const svg = document.querySelector('[data-testid="start-ride"] svg')!
        const area = document.querySelector('textarea')!
        const shape = () => Array.from(svg.querySelectorAll('.ride-bar'), (bar) => bar.getAttribute('d')).join()
        let last = shape()
        const changes: number[] = []
        let from = 0
        const watch = new MutationObserver(() => {
          const next = shape()
          if (next !== last) changes.push(performance.now() - from)
          last = next
        })
        watch.observe(svg, { subtree: true, childList: true, attributes: true })
        from = performance.now()
        // As a key does: the value changes and an input event follows.
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, `${area.value} and 5 sprints`)
        area.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((done) => setTimeout(done, 700))
        watch.disconnect()
        return { first: changes[0] ?? null, changes: changes.length }
      })
      expect(seen.first, motion).not.toBeNull()
      waits.push(seen.first!)
      moves.push(seen.changes)
    }
    expect(Math.min(...waits), motion).toBeLessThan(100)
    // One step under reduced motion; several on the way there otherwise.
    if (motion === 'reduce') expect(Math.max(...moves)).toBe(1)
    else expect(Math.max(...moves)).toBeGreaterThan(1)
    console.log(`${motion}: first change after ${waits.map((ms) => ms.toFixed(0)).join(', ')} ms`)
  }
})

test("a tap changes the words, the browser's own undo takes it back, and only the words are sent", async ({ page }) => {
  const sent = await canned(page, true)
  await open(page, 'en')
  await box(page).click()
  await page.keyboard.type('30 minutes, two climbs, hard')
  await page.getByRole('button', { name: 'Change 2 climbs' }).click()
  await page.getByRole('button', { name: '3 climbs', exact: true }).click()
  await expect(box(page)).toHaveValue('30 minutes, 3 climbs, hard')
  await expect(page.getByRole('button', { name: 'Change 3 climbs' })).toBeFocused()
  await box(page).focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(box(page)).toHaveValue('30 minutes, two climbs, hard')
  await page.getByTestId('music-ask').getByRole('button', { name: 'Rock' }).click()
  await expect(box(page)).toHaveValue('30 minutes, two climbs, hard. Make it rock music.')
  await expect(page.getByTestId('music-ask')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(box(page)).toHaveValue('30 minutes, two climbs, hard')
  await start(page).click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toEqual({
    kind: 'interpret_request',
    input: {
      request: '30 minutes, two climbs, hard',
      mowl_connection_id: 'c0000000-0000-4000-8000-000000000001',
      spotify_connection_id: 'c0000000-0000-4000-8000-000000000002',
    },
  })
})

test('the shape is read out once, after typing has paused', async ({ page }) => {
  await canned(page, true)
  await open(page, 'en')
  await page.evaluate(() => {
    const said: string[] = []
    ;(window as unknown as { said: string[] }).said = said
    const status = document.querySelector('[data-testid="ride-said"]')!
    new MutationObserver(() => said.push(status.textContent ?? '')).observe(status, { childList: true, characterData: true, subtree: true })
  })
  await box(page).click()
  await page.keyboard.type('45 minutes, 3 climbs', { delay: 60 })
  await expect(page.getByTestId('ride-said')).toHaveText('Rough shape: 45 min, 3 climbs, moderate.')
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(['Rough shape: 45 min, 3 climbs, moderate.'])
})

test("a length above the plan's longest class is said before the button, and a tap shortens the words", async ({ page }) => {
  await canned(page, true)
  await open(page, 'en')
  await box(page).fill('A 120 minute ride with 3 climbs')
  await expect(page.getByTestId('over-plan')).toContainText('Your plan allows classes of up to 75 minutes.')
  await page.getByRole('button', { name: 'Make it 75 minutes' }).click()
  await expect(box(page)).toHaveValue('A 75 minute ride with 3 climbs')
  await expect(page.getByTestId('over-plan')).toHaveCount(0)
})

test('typing 2000 characters stays smooth', async ({ page }) => {
  await canned(page, true)
  await open(page, 'en')
  const sentence = 'We want 45 minutes with 3 big climbs, 8 x 30 sec sprints and rock music. '
  await box(page).fill(sentence.repeat(30).slice(0, 1940))
  await box(page).focus()
  await page.keyboard.press('End')
  // What each key costs the page: from the key to the frame after it.
  await page.evaluate(() => {
    const costs: number[] = []
    ;(window as unknown as { costs: number[] }).costs = costs
    document.querySelector('textarea')!.addEventListener('keydown', () => {
      const from = performance.now()
      requestAnimationFrame(() => setTimeout(() => costs.push(performance.now() - from)))
    })
  })
  for (const key of 'and then a hard finish for the last one.') {
    await page.keyboard.type(key)
    await page.waitForTimeout(80)
  }
  const costs = (await page.evaluate(() => (window as unknown as { costs: number[] }).costs)).sort((a, b) => a - b)
  const [median, worst] = [costs[Math.floor(costs.length / 2)]!, costs.at(-1)!]
  console.log(`2000 characters: median ${median.toFixed(1)} ms, worst ${worst.toFixed(1)} ms a key`)
  expect(median).toBeLessThan(80)
})

test('an open music panel lies over neither the button nor the ride', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await canned(page, true)
  await open(page, 'en')
  await box(page).fill(WORDS.en!)
  await page.getByRole('button', { name: /^Add music/ }).click()
  const panel = (await page.getByRole('group', { name: 'Add music to your request' }).boundingBox())!
  expect((await start(page).boundingBox())!.y).toBeGreaterThanOrEqual(panel.y + panel.height)
  expect((await ride(page).boundingBox())!.y).toBeGreaterThanOrEqual(panel.y + panel.height)
})

test('"Surprise me" is there only while the box is empty, and the page holds with it and without it', async ({ page }) => {
  await canned(page, true)
  for (const code of CODES) {
    for (const [width, height] of [[320, 640], [390, 844], [1280, 800]] as const) {
      await page.setViewportSize({ width, height })
      await open(page, code)
      const surprise = page.locator('form button', { has: page.locator('svg.lucide-shuffle') })
      const holds = async () => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
        const at = (await start(page).boundingBox())!
        expect(at.x + at.width).toBeLessThanOrEqual(width)
        expect((await ride(page).boundingBox())!.y).toBeGreaterThanOrEqual(at.y + at.height)
        return at
      }
      await expect(surprise).toBeVisible()
      const before = await holds()
      const beside = (await surprise.boundingBox())!
      expect(beside.x + beside.width).toBeLessThanOrEqual(width)
      expect(beside.y >= before.y + before.height || beside.x >= before.x + before.width).toBe(true)
      await box(page).fill(WORDS[code]!)
      await expect(surprise).toHaveCount(0)
      await holds()
      await box(page).fill('')
      await expect(surprise).toBeVisible()
      // A tap by key: the button goes away with the empty box, and the next Tab is not at the page's top.
      await surprise.focus()
      await page.keyboard.press('Enter')
      await expect(surprise).toHaveCount(0)
      expect(await page.evaluate(() => document.activeElement?.contains(document.querySelector('form button[type="submit"]')) === true && document.activeElement !== document.body)).toBe(true)
      await holds()
    }
  }
})

// The chips are 36 px high so that the ride stays on the first screen, and answer a finger on 44 px: the size
// and the places of their areas are measured, and points 1.5 px inside them are asked for what they hit.
for (const composer of [true, false]) {
  test(`${composer ? 'composer' : 'classic'}: every chip answers on 44 px, and none on another's, also when the rows wrap`, async ({ page }) => {
    await canned(page, composer)
    for (const code of CODES) {
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 1600 })
        await open(page, code)
        const answers = async (state: string) => {
          const found = await page.evaluate(() => {
            const chips = [...document.querySelectorAll('[data-testid="read-words"] button, [data-testid="music-ask"] button, [data-testid="over-plan"] button')]
            const wrong = chips.flatMap((chip) => {
              const box = chip.getBoundingClientRect()
              const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
              const [dx, dy] = [Math.max(box.width / 2, 22) - 1.5, Math.max(box.height / 2, 22) - 1.5]
              const missed = [[x, y - dy], [x, y + dy], [x - dx, y], [x + dx, y], [box.left + 3, y - dy], [box.right - 3, y + dy]].filter(
                ([px, py]) => document.elementFromPoint(px!, py!)?.closest('button') !== chip,
              )
              return missed.length > 0 ? [`${chip.textContent} ${JSON.stringify(missed)}`] : []
            })
            const areas = chips.map((chip) => {
              const box = chip.getBoundingClientRect()
              const after = getComputedStyle(chip, '::after')
              const border = parseFloat(getComputedStyle(chip).borderTopWidth)
              const [up, side] = [-parseFloat(after.top) - border, Math.max(-parseFloat(after.left) - border, 0)]
              return { left: box.left - side, right: box.right + side, top: box.top - up, bottom: box.bottom + up }
            })
            const small = areas.filter((a) => a.right - a.left < 43.9 || a.bottom - a.top < 43.9).length
            const overlaps = areas.filter((a, i) =>
              areas.some((b, n) => n > i && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.1),
            ).length
            const highest = Math.max(...chips.map((chip) => chip.getBoundingClientRect().height))
            // and no other control of the form loses its own edge to one of them
            const lost = [...document.querySelectorAll('form button, form select, form textarea')].filter((one) => {
              const { left, top, width: wide, height } = one.getBoundingClientRect()
              return [top + 1.5, top + height - 1.5].some((py) => {
                const hit = document.elementFromPoint(left + wide / 2, py)
                const chip = hit?.closest('button') ?? null
                return chip !== null && chip !== one && chips.includes(chip)
              })
            })
            return { count: chips.length, small, overlaps, wrong, lost: lost.length, highest }
          })
          expect(found, `${code} ${String(width)} ${state}`).toMatchObject({ small: 0, overlaps: 0, wrong: [], lost: 0 })
          expect(found.count).toBeGreaterThan(3)
          expect(found.highest).toBeLessThanOrEqual(37)
        }
        await box(page).fill(WORDS[code]!.replace('45', '120'))
        await expect(page.getByTestId('music-ask')).toBeVisible()
        await expect(page.getByTestId('over-plan')).toBeVisible()
        await answers('read')
        await page.locator('[data-field="climbs"]').click()
        await answers('values open')
        await page.locator('[data-choice]').first().click()
        await expect(page.getByTestId('words-said')).not.toBeEmpty()
        await answers('changed')
      }
    }
  })
}
