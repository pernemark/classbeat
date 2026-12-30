import { expect, test, type Page } from '@playwright/test'
import { CLASS_ID, cannedClass, interval } from './class-page-bar-helpers'
import { editableClass } from './class-parts-helpers'
import { CODES } from './lang-url-helpers'

// Issue #1660: the light, the ride, its buttons and the names of the parts on the narrowest phone with
// ordinary and large text (as in large-text-phone.spec.ts), on paper and in forced colours. The names are
// long single words, as Swedish and Danish make them. jsdom has no layout, so only a browser can tell.

const NAMES = [
  'Uppvärmning',
  'Uthållighetsintervaller',
  'Backintervaller',
  'Udholdenhedsintervaller',
  'Supramaximalstyrkeuthållighetsblock',
  'Hill',
  'Neuromuscular activation',
  'Cooldown',
]
const LAST = NAMES.length - 1
const kind = (i: number) => (i === 0 ? 'warmup' : i === LAST ? 'cooldown' : 'main')

/** Every zone, a cadence of every length, both positions and a cue of one long word. */
const RIDE = NAMES.map((name, i) => ({
  name,
  kind: kind(i),
  intervals: [
    { ...interval(120, (i % 7) + 1), rpm: ([[70, 90], [100, 110], 'beat', [60, 60]] as const)[i % 4] },
    { ...interval(180, ((i + 3) % 7) + 1), standing: i % 2 === 0, cue: i === 3 ? 'Overkropsafspændingsøvelser' : 'Breathe' },
  ],
}))
const RUN = NAMES.map((name, i) => ({
  name,
  kind: kind(i),
  intervals: [120, 180].map((sec, half) => ({ sec, zone: ((i + half) % 7) + 1, gradient: half, cue: 'Breathe' })),
}))
type Segments = Parameters<typeof cannedClass>[1] extends { segments?: infer S } | undefined ? S : never

const light = (page: Page) => page.getByTestId('ride-light')
const controls = (page: Page) => page.getByTestId('ride-controls').getByRole('button')
const partName = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function open(page: Page, { code = 'en', composer = true, running = false } = {}): Promise<void> {
  await cannedClass(page, { composer, segments: (running ? RUN : RIDE) as unknown as Segments })
  await page.goto(`/${code}/classes/${CLASS_ID}`)
  await expect(light(page)).toContainText(NAMES[0]!)
  await page.evaluate(() => document.fonts.ready)
}

/** The reader's default text size, as the browser's own setting does it (Chromium only). */
async function textSize(page: Page, px: number): Promise<void> {
  const client = await page.context().newCDPSession(page)
  await client.send('Page.enable')
  await client.send('Page.setFontSizes', { fontSizes: { standard: px, fixed: px } })
}

/** What does not fit: the page itself, words outside their box or the screen, and words over other words. */
const misfits = (page: Page) =>
  page.evaluate(() => {
    const root = document.documentElement
    const wrong: string[] = []
    if (root.scrollWidth > root.clientWidth) wrong.push(`the page is ${String(root.scrollWidth)} px wide`)
    const lightBox = document.querySelector('[data-testid="ride-light"]')
    const list = document.querySelector('[data-testid="segment-list"]')
    const cards = [...document.querySelectorAll('section[aria-labelledby="song-by-song-title"] h4')]
    const buttons = [...document.querySelectorAll('[data-testid="ride-controls"] button')]
    // The controls of a part (#1661): each by itself, what is written under them, and the note in the bottom bar.
    // And a song search (#1665): its status, what is said under it, and Stop.
    const parts = [
      ...document.querySelectorAll('[data-testid="part-controls"] :is(button, p, li), [data-testid="part-controls"], [data-testid="unsent-wish"]'),
      ...document.querySelectorAll('[data-testid="running-ride"], [data-testid="running-ride"] :is(button, p)'),
    ]
    for (const slot of document.querySelectorAll('[data-slot]')) {
      const box = slot.getBoundingClientRect()
      if (box.width < 2 || box.left < 0 || box.right > root.clientWidth) wrong.push(`slot ${slot.getAttribute('data-slot')!} is ${String(box.width)} px wide at ${String(box.left)}`)
    }
    for (const one of parts) {
      const { overflowX, overflowY } = getComputedStyle(one)
      const cut = [one, ...one.querySelectorAll('*')].some((e) => getComputedStyle(e).overflowX === 'hidden' && e.scrollWidth > e.clientWidth && !e.matches('.sr-only'))
      if (cut || overflowX === 'hidden' || overflowY === 'hidden') wrong.push(`"${one.textContent}" can be cut`)
    }
    for (const box of [lightBox, list, ...cards, ...buttons, ...parts]) {
      if (box === null) continue
      const outer = box.getBoundingClientRect()
      const style = getComputedStyle(box)
      const left = Math.max(0, outer.left + parseFloat(style.paddingLeft))
      const right = Math.min(root.clientWidth, outer.right - parseFloat(style.paddingRight))
      const words: { text: string; owner: Element; rects: DOMRect[] }[] = []
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const owner = node.parentElement!
        // Not what the page hides (on paper, the controls), nor a line that is cut on purpose.
        if (node.textContent!.trim() === '' || owner.closest('.sr-only') !== null || !owner.checkVisibility()) continue
        if (box === lightBox && getComputedStyle(owner).overflowY === 'hidden') {
          // With ordinary text a cue ends after two lines and the song after one; with large text nothing is cut.
          if (parseFloat(getComputedStyle(root).fontSize) > 16) wrong.push(`"${node.textContent!}" can be cut`)
          continue
        }
        const range = document.createRange()
        range.selectNodeContents(node)
        words.push({ text: node.textContent!, owner, rects: [...range.getClientRects()] })
      }
      for (const { text, rects } of words) {
        if (rects.some((r) => r.left < left - 0.5 || r.right > right + 0.5)) wrong.push(`"${text}" leaves its box`)
      }
      if (box !== lightBox) continue
      // The figures stand beside or under each other, never over each other.
      words.forEach((a, i) => {
        for (const b of words.slice(i + 1)) {
          const over = a.rects.some((r) =>
            b.rects.some((s) => Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > r.height / 3),
          )
          if (over) wrong.push(`"${a.text}" lies over "${b.text}"`)
        }
      })
    }
    return wrong
  })

for (const composer of [true, false]) {
  for (const px of [16, 24]) {
    for (const code of CODES) {
      test(`the ride fits 320 px with ${String(px)} px text and long names in ${code} (${composer ? 'composer' : 'classic'} class page)`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 })
        await textSize(page, px)
        await open(page, { code, composer })
        expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(px)
        // At every place of the ride, and the light keeps its height so that the ride does not move.
        const heights = new Set<number>()
        const slider = page.getByTestId('ride-seek').locator('input')
        await slider.focus()
        for (let i = 0; i < 2 * NAMES.length; i += 1) {
          expect(await misfits(page), `interval ${String(i + 1)}`).toEqual([])
          heights.add(Math.round((await light(page).boundingBox())!.height))
          await page.keyboard.press('ArrowRight')
        }
        expect([...heights], 'the heights of the light').toHaveLength(1)
        // The buttons with their other words, while the class runs past.
        await controls(page).first().click()
        if ((await controls(page).count()) > 1) await controls(page).nth(1).click()
        expect(await misfits(page), 'while rehearsing').toEqual([])
        for (const button of await controls(page).all()) {
          expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
        }
      })
    }
  }
}

/** A control of the part at the place, in any language. */
const part = (page: Page, press: string) => page.locator(`[data-press="${press}"]`)
const editable = (page: Page) => editableClass(page, { composer: true, saved: true, segments: RIDE as unknown as NonNullable<Parameters<typeof editableClass>[1]>['segments'] })

for (const px of [16, 24]) {
  for (const code of CODES) {
    test(`the controls of a part and what they say fit 320 px with ${String(px)} px text in ${code}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 })
      await textSize(page, px)
      const heights = async () => {
        for (const button of await page.getByTestId('part-controls').getByRole('group').getByRole('button').all()) {
          const box = (await button.boundingBox())!
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
        }
      }
      // Before the approval: a wish of every kind, its sentence and the note at the next step.
      await open(page, { code })
      await partName(page, NAMES[4]!).click()
      for (const press of ['length+', 'effort-', 'standing']) {
        await part(page, press).click()
        expect(await misfits(page), `a wish: ${press}`).toEqual([])
      }
      await expect(page.getByTestId('unsent-wish').first()).toBeVisible()
      await heights()
      // A draft: the message with Undo, a control that is off with its reason, and a refusal with the way on.
      const state = await editable(page)
      await page.goto(`/${code}/classes/${CLASS_ID}`)
      await expect(light(page)).toContainText(NAMES[0]!)
      await partName(page, NAMES[4]!).click()
      const said = page.getByTestId('part-outcome')
      for (const press of ['length-', 'effort-', 'standing']) {
        await part(page, press).click()
        await expect(said.getByRole('button')).toHaveCount(1)
        expect(await misfits(page), `the message: ${press}`).toEqual([])
      }
      await heights()
      await partName(page, NAMES[6]!).click()
      await expect(page.getByTestId('part-reasons')).toBeVisible()
      expect(await misfits(page), 'a reason').toEqual([])
      await partName(page, NAMES[4]!).click()
      state.refuse = 'class_length_out_of_tolerance'
      await part(page, 'length-').click()
      await expect(said.getByRole('alert')).toBeVisible()
      expect(await misfits(page), 'a refusal').toEqual([])
    })
  }
}

for (const px of [16, 24]) {
  for (const code of CODES) {
    test(`a song search with its slots and its status fits 320 px with ${String(px)} px text in ${code}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 })
      await textSize(page, px)
      const state = await cannedClass(page, { finding: { ready: 5, again: false }, segments: RIDE as unknown as Segments })
      await page.goto(`/${code}/classes/${CLASS_ID}`)
      await expect(page.locator('[data-filled="true"]')).toHaveCount(5)
      await page.evaluate(() => document.fonts.ready)
      expect(await misfits(page), 'five songs ready').toEqual([])
      const stop = page.getByTestId('running-ride').getByRole('button').last()
      expect((await stop.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      // The place moves on the plot and not on the slots, and the light has its line free for a song.
      const plot = (await page.locator('.profile-plot').boundingBox())!
      const seek = (await page.getByTestId('ride-seek').boundingBox())!
      expect(seek.y + seek.height).toBeCloseTo(plot.y + plot.height, 0)
      // The longest words: the count started again, and a stop that got no answer.
      state.finding = { ready: 5, again: true }
      await page.reload()
      await expect(page.locator('[data-filled="true"]')).toHaveCount(1)
      await page.route('**/cancel', (route) => route.abort())
      await stop.click()
      await expect(page.getByTestId('write-outcome')).toHaveText(/\S/)
      await expect(stop).toBeEnabled()
      expect(await misfits(page), 'started again, and a lost stop').toEqual([])
    })
  }
}

test('on paper a song search has the ride and no control', async ({ page }) => {
  await cannedClass(page, { finding: { ready: 5, again: false }, segments: RIDE as unknown as Segments })
  await page.goto(`/en/classes/${CLASS_ID}`)
  await expect(page.locator('[data-filled="true"]')).toHaveCount(5)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.profile-plot')).toBeVisible()
  const printed = await page.locator('button').evaluateAll((all) => all.filter((b) => b.getClientRects().length > 0).map((b) => (b as HTMLElement).innerText.trim()))
  expect(printed).toEqual(NAMES)
})

test('in forced colours a full slot is told from an empty one', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await cannedClass(page, { finding: { ready: 5, again: false }, segments: RIDE as unknown as Segments })
  await page.goto(`/en/classes/${CLASS_ID}`)
  await expect(page.locator('[data-filled="true"]')).toHaveCount(5)
  const ground = (slot: number) => page.locator(`[data-slot="${String(slot)}"]`).evaluate((e) => getComputedStyle(e.firstElementChild ?? e).backgroundColor)
  expect(await ground(1)).not.toBe(await ground(8))
})

test('on paper there is no control of a part, no message and no note', async ({ page }) => {
  await editable(page)
  await page.goto(`/en/classes/${CLASS_ID}`)
  await part(page, 'effort+').click()
  await expect(page.getByTestId('part-outcome').getByRole('button', { name: 'Undo' })).toBeVisible()
  const [controlsOf, said] = [page.getByTestId('part-controls'), page.getByTestId('part-outcome')]
  await page.emulateMedia({ media: 'print' })
  await expect(controlsOf).toBeHidden()
  await expect(said).toBeHidden()
  await expect(page.getByRole('link', { name: 'Fine-tune' })).toBeHidden()
  await page.emulateMedia({ media: 'screen' })
  await open(page)
  await part(page, 'effort+').click()
  await expect(page.getByTestId('unsent-wish')).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await expect(controlsOf).toBeHidden()
  await expect(page.getByTestId('unsent-wish')).toBeHidden()
})

test('the figures of a run fit 320 px with 24 px text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await textSize(page, 24)
  await open(page, { code: 'da', running: true })
  await expect(light(page)).toContainText('løbebånd')
  expect(await misfits(page)).toEqual([])
})

for (const composer of [true, false]) {
  test(`a part name is text in its row, and 44 px high to press (${composer ? 'composer' : 'classic'} class page)`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, { composer })
    const name = partName(page, 'Backintervaller')
    expect((await name.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    // The row is as it was with plain text: the same type, and not a pixel higher.
    const { button, text } = await name.evaluate((e: HTMLElement) => {
      const row = e.closest('h4') ?? e.closest('li')!.firstElementChild!
      const seen = (one: Element) => {
        const { fontFamily, fontSize, fontStretch, lineHeight, wordSpacing } = getComputedStyle(one)
        return { fontFamily, fontSize, fontStretch, lineHeight, wordSpacing, row: Math.round(row.getBoundingClientRect().height) }
      }
      const button = seen(e)
      const span = document.createElement('span')
      span.textContent = e.textContent
      e.replaceWith(span)
      return { button, text: seen(span) }
    })
    expect(button).toEqual(text)
  })
}

for (const composer of [true, false]) {
  test(`on paper the parts have their names and no control is printed (${composer ? 'composer' : 'classic'} class page)`, async ({ page }) => {
    await open(page, { composer })
    await page.emulateMedia({ media: 'print' })
    for (const name of NAMES) {
      await expect(partName(page, name), name).toBeVisible()
      const box = (await partName(page, name).boundingBox())!
      expect(box.width, name).toBeGreaterThan(20)
      expect(box.height, name).toBeGreaterThan(10)
    }
    // Whatever else can be pressed means nothing on paper: a new button is either a part's name or carries
    // `data-screen-only`.
    const printed = await page.locator('button').evaluateAll((all) =>
      all.filter((b) => b.getClientRects().length > 0).map((b) => (b as HTMLElement).innerText.trim()),
    )
    expect(printed).toEqual(NAMES)
    // The mark of the place is the screen's.
    await expect(partName(page, NAMES[0]!)).toHaveCSS('text-decoration-line', 'none')
    expect(await misfits(page)).toEqual([])
    await page.emulateMedia({ media: 'screen' })
    await expect(controls(page).first()).toBeVisible()
    if (composer) await expect(page.getByTestId('segment-list').getByRole('button', { name: /^Swap/ }).first()).toBeVisible()
  })
}

test('in forced colours the light keeps its zone, and the names, the place and a pressed button are told', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await textSize(page, 24)
  await page.emulateMedia({ forcedColors: 'active' })
  await open(page)
  await expect(light(page)).toHaveCSS('color', 'rgb(20, 20, 20)')
  await expect(light(page)).toHaveCSS('background-color', 'rgb(142, 153, 168)')
  expect(await misfits(page)).toEqual([])
  const system = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'))
    const read = (colour: string) => {
      probe.style.color = colour
      return getComputedStyle(probe).color
    }
    const found = { text: read('CanvasText'), chosen: read('Highlight'), button: read('ButtonText') }
    probe.remove()
    return found
  })
  await expect(page.getByTestId('ride-head')).toHaveCSS('fill', system.text)
  // The part of the place is told by a mark and a thicker line, not by a colour.
  await expect(partName(page, NAMES[0]!)).toHaveCSS('color', system.button)
  await expect(partName(page, NAMES[0]!)).toHaveCSS('text-decoration-thickness', '4px')
  await expect(partName(page, NAMES[1]!)).toHaveCSS('text-decoration-thickness', '1px')
  const beat = controls(page).nth(1)
  await beat.click()
  await expect(beat).toHaveAttribute('aria-pressed', 'true')
  await expect(beat).toHaveCSS('background-color', system.chosen)
})
