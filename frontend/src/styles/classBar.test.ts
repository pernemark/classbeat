import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Issue #1656: the composer class page's bottom bar. jsdom has no layout, so the browser check is
// e2e/tests/class-page-bar.spec.ts; this keeps the shape of the rules.
const src = join(import.meta.dirname, '..')
const css = readFileSync(join(src, 'styles/class-bar.css'), 'utf8')

describe('the class bar', () => {
  it('is fixed at the very bottom, clear of the safe area, below the two-column width', () => {
    const block = css.slice(css.indexOf('@media (width < 64rem)'))
    const bar = block.slice(block.indexOf('.class-bar {'), block.indexOf('}'))
    expect(bar).toContain('position: fixed')
    expect(bar).toContain('inset: auto 0 0')
    expect(bar).toContain('var(--cb-safe-bottom)')
  })

  it.each([
    ['the end of the page', /body \{\s*padding-bottom: var\(--cb-foot-h\)/],
    ['focused content', /scroll-padding-bottom: calc\(var\(--cb-foot-h\) \+/],
    ['the cookie notice as a card', /\.cookie-notice \{\s*bottom: calc\(var\(--cb-classbar-h, 0px\) \+/],
    ['the cookie notice as a bar', /\.cookie-notice \{\s*bottom: var\(--cb-classbar-h, 0px\)/],
  ])('leaves %s free of the bar', (_, rule) => {
    expect(css).toMatch(rule)
  })
})

describe('raw text boxes', () => {
  it('use the body font: the app has no preflight, so a browser gives a textarea a monospace one', () => {
    const files = readdirSync(join(src, 'components'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'))
    const raw = files.flatMap((file) => {
      const text = readFileSync(join(src, 'components', file), 'utf8')
      return [...text.matchAll(/(.{0,400})<textarea([^>]*?(?:=>[^>]*?)*)\/>/gs)].map((m) => ({ file, tag: m[2]!, before: m[1]! }))
    })
    expect(raw.length).toBeGreaterThanOrEqual(6)
    const bare = raw.filter(({ tag, before }) => !/className="[^"]*\bfont-sans\b/.test(tag) && !before.includes('"field"')).map((r) => r.file)
    // `newclass/inputs.tsx` names its classes through `cn`; inputs.test.tsx checks it.
    expect(bare.filter((f) => !f.endsWith(join('newclass', 'inputs.tsx')))).toEqual([])
  })
})
