import { expect, test, type Page, type Request } from '@playwright/test'
import { CODES, WORDS as UI, type Code } from './lang-url-helpers'
import { canned } from './start-canned'

// #1663, ADR 0043 section 6: the box on the front page, before there is an account. The page is the served
// one: prerendered, with the real scripts, styles and headers. Every request is watched, because the words
// are personal text that must reach none of them.

const PHONE = { width: 390, height: 844 }
const SECRET = 'zebra'
const TYPED: Record<Code, string> = {
  en: `45 minutes for ${SECRET}, sprints and two climbs, hard`,
  sv: `45 minuter för ${SECRET}, sprintar och två klättringar, hårt`,
  da: `45 minutter for ${SECRET}, sprints og to stigninger, hårdt`,
}
const KEY = 'classbeat.words'

const box = (page: Page) => page.locator('.hero textarea')
const join = (page: Page, code: Code) => page.locator('.hero').getByRole('link', { name: UI[code].landingSignUp })
const ride = (page: Page) => page.getByTestId('start-ride').locator('svg')
const kept = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), KEY)

/** Every request of the page as one text: address, headers and body. */
async function said(requests: Request[]): Promise<string> {
  const all = await Promise.all(requests.map(async (r) => `${r.url()} ${JSON.stringify(await r.allHeaders())} ${r.postData() ?? ''}`))
  return decodeURIComponent(all.join('\n').replaceAll('%', '%25'))
}

async function open(page: Page, code: Code): Promise<void> {
  await page.goto(`/${code}`)
  await expect(page.getByLabel(UI[code].language)).toBeVisible() // the client has taken over and knows the session
  await page.evaluate(() => document.fonts.ready)
}

for (const code of CODES) {
  test(`${code}: the box, the button and the top of the ride are on the first phone screen, empty and written in`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await open(page, code)
    for (const words of ['', TYPED[code]]) {
      await box(page).fill(words)
      if (words !== '') await expect(page.locator('.hero [data-field]').first()).toBeVisible()
      const button = (await join(page, code).boundingBox())!
      expect(button.y + button.height, `the button with "${words}"`).toBeLessThanOrEqual(PHONE.height)
      expect((await ride(page).boundingBox())!.y, `the ride's top with "${words}"`).toBeLessThan(PHONE.height - 40)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
    }
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), String(width)).toBeLessThanOrEqual(0)
    }
  })

  test(`${code}: writing asks the network for nothing, and the words are in no request on the way to sign-up`, async ({ page }) => {
    const requests: Request[] = []
    page.on('request', (r) => requests.push(r))
    await open(page, code)
    await page.waitForLoadState('networkidle')
    const before = requests.length
    await box(page).click()
    await page.keyboard.type(TYPED[code])
    await expect(page.locator('.hero [data-field]').first()).toBeVisible()
    await page.waitForTimeout(1200)
    expect(requests.slice(before).map((r) => r.url())).toEqual([])
    expect(await kept(page)).toBeNull()
    await join(page, code).click()
    await expect(page).toHaveURL(new RegExp(`/${code}/signup$`))
    await page.waitForLoadState('networkidle')
    expect(requests.length).toBeGreaterThan(before)
    expect(await said(requests)).not.toContain(SECRET)
    expect(await kept(page)).toContain(SECRET)
    expect(await page.evaluate(() => document.cookie)).not.toContain(SECRET)
  })
}

test('what is typed before the scripts arrive is still there after them, with the focus and the caret', async ({ page }) => {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/assets\/.*\.js(\?.*)?$/, async (route) => {
    await gate
    await route.continue()
  })
  await page.goto('/en', { waitUntil: 'commit' })
  await box(page).click()
  await page.keyboard.type('two climbs, hard')
  await page.keyboard.press('Home')
  await page.keyboard.type('30 minutes, ')
  await expect(page.locator('.hero [data-field]')).toHaveCount(0)
  release()
  await expect(page.locator('.hero [data-field]').first()).toBeVisible()
  await expect(box(page)).toBeFocused()
  await page.keyboard.type('and ')
  await expect(box(page)).toHaveValue('30 minutes, and two climbs, hard')
})

test('a link fills nothing, and Enter puts nothing in the address', async ({ page }) => {
  await page.goto(`/en?words=${SECRET}&prompt=${SECRET}&request=${SECRET}#${SECRET}`)
  await expect(page.getByLabel('Language')).toBeVisible()
  await expect(box(page)).toHaveValue('')
  await page.goto('/en')
  await box(page).fill('two climbs')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/en$/)
})

test('back from sign-up to a page that says what is kept, and one press deletes it', async ({ page }) => {
  await open(page, 'en')
  await box(page).fill(TYPED.en)
  await join(page, 'en').click()
  await expect(page).toHaveURL(/\/signup$/)
  // A new visit, as the next person at the same browser: told that there are words, not which.
  await page.goto('/en')
  await expect(page.getByTestId('words-waiting')).toBeVisible()
  await expect(box(page)).toHaveValue('')
  await expect(page.locator('body')).not.toContainText(SECRET)
  await page.getByRole('button', { name: 'Delete them' }).click()
  await expect(page.getByTestId('words-waiting')).toHaveCount(0)
  expect(await kept(page)).toBeNull()
})

test('words more than a day old are gone as soon as any page opens', async ({ page }) => {
  await page.goto('/en')
  await page.evaluate((key) => {
    window.localStorage.setItem(key, JSON.stringify({ words: 'old', at: Date.now() - 24 * 3600 * 1000 }))
  }, KEY)
  await page.goto('/en/help')
  await expect.poll(() => kept(page)).toBeNull()
})

test('the ride is there at once under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 'en')
  await box(page).fill('45 minutes, 3 climbs')
  await expect(page.locator('.hero [data-field]').first()).toBeVisible()
  const shape = () => ride(page).evaluate((svg) => Array.from(svg.querySelectorAll('.ride-bar'), (bar) => bar.getAttribute('d')).join())
  const first = await shape()
  await page.waitForTimeout(400)
  expect(await shape()).toBe(first)
})

for (const composer of [true, false]) {
  test(`after sign-in the words wait on the start page, ${composer ? 'composer' : 'classic'}: once, and nothing starts`, async ({ page }) => {
    const sent = await canned(page, composer)
    for (const code of CODES) {
      for (const [width, height] of [[390, 844], [1280, 800]] as const) {
        await page.setViewportSize({ width, height })
        await page.goto(`/${code}/help`)
        await page.evaluate(([key, words]) => {
          window.localStorage.setItem(key!, JSON.stringify({ words, at: Date.now() }))
        }, [KEY, TYPED[code]])
        await page.goto(`/${code}/classes/new`)
        const area = page.locator('form textarea')
        await expect(area).toHaveValue(TYPED[code])
        await expect(page.getByTestId('front-page-note')).toBeVisible()
        await expect(page.getByTestId('plan-length')).toBeVisible()
        await expect(page.getByTestId('music-ask')).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        const button = (await page.locator('form button[type="submit"]').boundingBox())!
        expect(button.y + button.height, `${code}, ${String(width)}: the button`).toBeLessThanOrEqual(height)
        expect((await ride(page).boundingBox())!.y, `${code}, ${String(width)}: the ride's top`).toBeLessThan(height - 20)
        expect(await kept(page)).toBeNull()
      }
    }
    expect(sent).toEqual([])
    await page.reload()
    await expect(page.locator('form textarea')).toHaveValue('')
  })
}
