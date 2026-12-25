import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Issue 1270 and ADR 0043 section 2: the Landing's first screen (badge, title, lead, button) is in view
// with no scroll, and the example ride fills the rest of it. The height comes from the small viewport
// (`svh`, so the browser toolbar counts) minus a header allowance, with a `vh` fallback. The browser
// check is e2e/tests/landing-phone.spec.ts; this keeps the rule's shape.
const dir = import.meta.dirname
const css = readFileSync(join(dir, 'hero.css'), 'utf8')
const start = css.indexOf('@media (max-width: 40rem) {')

function rule(sheet: string, selector: string): string {
  const open = sheet.indexOf(`${selector} {`)
  expect(open, selector).toBeGreaterThanOrEqual(0)
  return sheet.slice(open, sheet.indexOf('}', open))
}

describe('the hero', () => {
  const hero = rule(css, '\n.hero')
  const lines = hero.split('\n').filter((l) => l.includes('min-height:'))

  it('is sized from the small viewport, with the large one as the fallback declared first', () => {
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('100vh - var(--hero-chrome)')
    expect(lines[1]).toContain('100svh - var(--hero-chrome)')
  })

  it('takes the cookie notice bar (#1273) off its height and off its floor', () => {
    for (const line of lines) {
      expect(line).toMatch(/clamp\(calc\(25rem - var\(--cb-notice-h\)\), calc\(100s?vh - var\(--hero-chrome\) - var\(--cb-notice-h\)\), 56rem\)/)
    }
    expect(readFileSync(join(dir, 'app.css'), 'utf8')).toMatch(/:root\s*\{\s*--cb-notice-h:\s*0px;/)
  })

  it('allows for a header of two rows on a phone (#1272), and for one row on a wide screen', () => {
    const phone = Number(/--hero-chrome:\s*([\d.]+)rem/.exec(css.slice(start))?.[1])
    expect(phone).toBeGreaterThanOrEqual(8.1)
    expect(phone).toBeLessThanOrEqual(9.5)
    expect(Number(/--hero-chrome:\s*([\d.]+)rem/.exec(hero)?.[1])).toBeGreaterThanOrEqual(3.8)
  })

  it('gives the rest of the screen to the ride', () => {
    expect(rule(css, '.hero__ride')).toMatch(/flex:\s*1 0 /)
  })

  it('lets the ride leave the content width on the Landing only, and keeps everything else inside it', () => {
    expect(rule(css, '.app-main:has(.hero)')).toMatch(/max-width:\s*none/)
    expect(rule(css, '.app-main:has(.hero) > div > :not(.landing-page)')).toContain('max-width: var(--cb-content-width)')
  })
})
