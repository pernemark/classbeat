import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// ADR 0013 section 2, amendment of 2026-11-11: the rules motion follows, checked on the sheets.
const SHEETS = ['motion.css', 'flywheel.css', 'motion-app.css', 'motion-feedback.css', 'motion-class.css'] as const
const css = (name: string) => readFileSync(join(import.meta.dirname, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The sheet without its `@media <query> { … }` blocks (nested braces included). */
function without(sheet: string, query: string): string {
  const open = `@media (${query}) {`
  let rest = sheet
  for (let at = rest.indexOf(open); at >= 0; at = rest.indexOf(open)) {
    let depth = 1
    let end = at + open.length
    while (depth > 0 && end < rest.length) {
      if (rest[end] === '{') depth++
      else if (rest[end] === '}') depth--
      end++
    }
    rest = rest.slice(0, at) + rest.slice(end)
  }
  return rest
}

/** The body of `@keyframes name`. */
function keyframes(sheet: string, name: string): string | undefined {
  return new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(sheet)?.[1]
}

describe('reduced motion', () => {
  it.each(SHEETS)('%s starts an animation only under prefers-reduced-motion: no-preference', (name) => {
    // Everywhere else in the sheet, before or after that block, an animation may only be declared
    // paused (the flywheel's still frame), and no scroll timeline may be set.
    const calm = without(css(name), 'prefers-reduced-motion: no-preference')
    expect(calm.length).toBeLessThan(css(name).length)
    for (const rule of calm.match(/animation:[^;]+;/g) ?? []) expect(rule, name).toMatch(/\bpaused;$/)
    expect(calm).not.toMatch(/animation-(timeline|name|delay)/)
  })

  it('the checker sees a moving rule placed after the block', () => {
    const sheet = '@media (prefers-reduced-motion: no-preference) {\n  .a {\n    animation: x 1s;\n  }\n}\n.b {\n  animation: x 1s;\n}\n'
    expect(without(sheet, 'prefers-reduced-motion: no-preference')).toBe('\n.b {\n  animation: x 1s;\n}\n')
  })

  it('keeps the flywheel a still picture: its wave stays paused at its phase, at its own length', () => {
    // tailwind.css cuts every animation to 0.01 ms and one round under reduced motion. The paused
    // wave needs its real length and its endless rounds for a negative delay to be a phase.
    const sheet = css('flywheel.css')
    const wave = /animation: fw-wave ([\d.]+s) [^;]*\bpaused;/.exec(sheet)?.[1]
    expect(wave).toBeDefined()
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(sheet)?.[1] ?? ''
    expect(reduced).toContain('.flywheel__bars rect')
    expect(reduced).toContain(`animation-duration: ${String(wave)} !important;`)
    expect(reduced).toContain('animation-iteration-count: infinite !important;')
  })
})

describe('what an entrance may change', () => {
  const all = SHEETS.map(css).join('\n')

  it('moves text and never fades or recolours it: only pictures change opacity', () => {
    // A block can rest half-way through its entrance (at the bottom edge of the screen, or in the
    // first frames of a list), so these keyframes must leave contrast alone. The others belong to
    // pictures: the playhead and veil, the dot, the flywheel, the burst.
    for (const name of ['reveal-in', 'card-arrive', 'badge-fill', 'row-in', 'notice-pop', 'check-pop', 'chart-in', 'draw-in', 'menu-grow']) {
      const body = keyframes(all, name)
      expect(body, name).toBeDefined()
      expect(body, name).not.toMatch(/opacity|(^|[^-])color:|filter/)
    }
  })

  it('clips only pictures, and never one that is fully on screen', () => {
    const sheet = css('motion.css')
    // On scroll, a clip belongs to an <svg> and ends when the picture has fully entered the screen.
    const rule = /([^{}]*)\{[^{}]*animation: draw-in[^{}]*\}/.exec(sheet)
    expect(rule?.[1]?.trim().split(/,\s*/)).toEqual(['svg.draw-in', '.draw-in-plot .profile-plot'])
    // The plot is ProfileChart's outer <svg>, named so that no icon inside it is drawn in too.
    const chart = readFileSync(join(import.meta.dirname, '../components/classes/ProfileChart.tsx'), 'utf8')
    expect(chart.match(/profile-plot/g)).toHaveLength(1)
    expect(chart).toMatch(/<svg viewBox=[^>]*className="profile-plot /)
    // The example page asks for it by wrapping its chart.
    const page = readFileSync(join(import.meta.dirname, '../pages/ExamplePage.tsx'), 'utf8')
    expect(page).toMatch(/<div className="draw-in-plot">\s*<ProfileChart /)
    expect(rule?.[0]).toContain('animation-timeline: view();')
    expect(rule?.[0]).toContain('animation-range: entry 0% entry 100%;')
    // No other scroll-driven keyframes clip anything.
    for (const name of ['reveal-in', 'card-arrive', 'badge-fill', 'rail-fill']) expect(keyframes(sheet, name), name).not.toMatch(/clip-path/)
  })

  it('measures only the steps of How it works from a line inside the screen, and they hide nothing', () => {
    // An inset timeline ends an entrance before its block is fully on screen or, here, starts it
    // late: a block can rest part-way through it for good. So whatever uses one may only move or
    // grow; it may never hide, clip or fade, not even a picture. Checked on every sheet.
    const sheet = all
    const inset = [...sheet.matchAll(/([^{}]*)\{[^{}]*animation: ([\w-]+)[^{}]*animation-timeline: view\([^)]+\)[^{}]*\}/g)]
    expect(inset.map((m) => m[1]?.trim())).toEqual(['.fill-step__badge', '.fill-step__card', '.fill-step:not(:last-child)::after'])
    for (const [, , name] of inset) {
      const body = keyframes(sheet, name ?? '')
      expect(body, name).toBeDefined()
      expect(body, name).not.toMatch(/opacity|clip-path|visibility|display|filter/)
    }
    // The rail's fill starts at nothing, which is why it lies over a rail that is always drawn.
    expect(sheet).toMatch(/\.fill-step:not\(:last-child\)::before,\s*\.fill-step:not\(:last-child\)::after \{[^}]*background: var\(--cb-line\);/)
  })

  it('lights a card under its text, not over it', () => {
    const sheet = css('motion.css')
    expect(/\.glow-card \{[^}]*isolation: isolate;/.test(sheet)).toBe(true)
    expect(/\.glow-card::before \{[^}]*z-index: -1;/.test(sheet)).toBe(true)
  })
})

// Amendment of 2026-12-22: the gliding pill, the stretching switch and the growing menu.
describe('the control transitions', () => {
  const sheet = css('motion-app.css')
  const calm = without(sheet, 'prefers-reduced-motion: no-preference')

  it('move only under prefers-reduced-motion: no-preference', () => {
    for (const selector of ['.seg-pill', '.switch-thumb', '.menu-content']) {
      expect(sheet, selector).toContain(selector)
      const still = [...calm.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter((m) => m[1]?.includes(selector))
      for (const [, , body] of still) expect(body, selector).not.toMatch(/transition|animation/)
    }
    expect(sheet).toContain("right 0.24s var(--cb-ease-edge),\n      left 0.24s var(--cb-ease-edge) 0.1s;")
    expect(sheet).toContain("right 0.26s var(--cb-ease-edge),\n      left 0.26s var(--cb-ease-edge) 0.14s;")
  })

  it('hands the selected look to the pill only while the pill is up', () => {
    const override = /\[data-pill\] > \[role='radio'\]\[aria-checked='true'\] \{([^}]*)\}/.exec(calm)?.[1]
    expect(override).toContain('background-color: transparent;')
    expect(override).toContain('box-shadow: none;')
    const pill = /\n\.seg-pill \{([^}]*)\}/.exec(calm)?.[1]
    expect(pill).toContain('background: var(--cb-surface);')
    expect(pill).toContain('box-shadow: inset 0 -2px 0 var(--cb-tab-mark);')
  })

  it('grows a menu from the corner at its button', () => {
    const open = /\.menu-content\[data-state='open'\] \{([^}]*)\}/.exec(sheet)?.[1]
    expect(open).toContain('transform-origin: var(--radix-dropdown-menu-content-transform-origin);')
    expect(open).toContain('animation: menu-grow ')
  })

  it('animates a menu only while it is open, so closing never delays the return of focus', () => {
    // Radix keeps a closing menu mounted for as long as the closed state has an animation.
    const rules = [...sheet.matchAll(/([^{}]*\.menu-content[^{}]*)\{/g)].map((m) => m[1]?.trim())
    expect(rules).toEqual([".menu-content[data-state='open']"])
    expect(keyframes(sheet, 'menu-grow')).toMatch(/^\s*from \{\s*scale: [\d.]+;\s*\}\s*$/)
  })
})

// Amendment of 2026-12-22: the placeholder becomes the chart, and the class length rolls.
describe('the arriving class', () => {
  const sheet = css('motion-class.css')
  const calm = without(sheet, 'prefers-reduced-motion: no-preference')

  it('takes the placeholder away exactly where the chart is uncovered: one length, one curve, both ways', () => {
    const plot = /\[data-arrival='playing'\] \.profile-plot \{\s*animation: plot-wipe ([^;]+);/.exec(sheet)?.[1]
    const ghost = /\[data-arrival='playing'\] \.chart-ghost \{\s*animation: ghost-wipe ([^;]+);/.exec(sheet)?.[1]
    expect(plot).toBe('0.6s var(--cb-ease-edge) both')
    expect(ghost).toBe(plot)
    expect(keyframes(sheet, 'plot-wipe')?.replace(/\s+/g, ' ').trim()).toBe('from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); }')
    expect(keyframes(sheet, 'ghost-wipe')?.replace(/\s+/g, ' ').trim()).toBe('from { clip-path: inset(0); } to { clip-path: inset(0 0 0 100%); }')
  })

  it('shows no placeholder over the chart where nothing may move, and it takes no pointer', () => {
    const ghost = /\.chart-ghost \{([^}]*)\}/.exec(calm)?.[1]
    expect(ghost).toContain('display: none;')
    expect(ghost).toContain('pointer-events: none;')
    expect(calm).not.toMatch(/animation/)
  })

  it('wipes only a seen chart: before that the placeholder rests', () => {
    expect(sheet).not.toMatch(/\[data-arrival\] \.(profile-plot|chart-ghost) \{[^}]*wipe/)
    expect(sheet).toMatch(/\.chart-ghost \.ghost-bars rect \{\s*animation: none;/)
  })

  it('prints the chart, not the placeholder', () => {
    const print = /@media print \{([\s\S]*?)\n {2}\}/.exec(sheet)?.[1] ?? ''
    expect(print).toMatch(/\[data-arrival\] \.chart-ghost \{\s*display: none;/)
    expect(print).toMatch(/\[data-arrival='playing'\] \.profile-plot \{\s*animation: none;/)
    // After the rules it overrides, at the same weight.
    expect(sheet.indexOf('@media print')).toBeGreaterThan(sheet.indexOf('animation: ghost-wipe'))
  })

  it('clips a rolling digit without fading or blurring it', () => {
    expect(/\.roll-reel \{([^}]*)\}/.exec(sheet)?.[1]).toContain('clip-path: inset(0);')
    expect(sheet).not.toMatch(/opacity|filter|mask/)
  })
})

describe('scroll-driven animations', () => {
  it('are used only where the browser has them', () => {
    const sheet = css('motion.css')
    const before = sheet.slice(0, sheet.indexOf('@supports (animation-timeline: view())'))
    expect(before).not.toMatch(/animation-timeline/)
    expect(sheet).toMatch(/animation-timeline: view\(/)
  })
})

// The public pages are compared before and after the client takes over the prerendered HTML
// (e2e/tests/public-takeover-cells.ts): motion there must be CSS, not a state a script sets.
describe('the public pages', () => {
  it('set no reveal or motion state from script', () => {
    const source = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8')
    for (const path of [
      'pages/LandingPage.tsx',
      'pages/HowItWorksPage.tsx',
      'pages/FeaturesPage.tsx',
      'pages/ExamplesPage.tsx',
      'pages/ExamplePage.tsx',
      'components/landing/LandingHero.tsx',
      'components/landing/HowItWorks.tsx',
      'components/landing/Flywheel.tsx',
      'components/classes/MiniProfile.tsx',
    ]) {
      expect(source(path), path).not.toMatch(/useEffect|useLayoutEffect|IntersectionObserver|setAttribute|classList/)
    }
  })
})
