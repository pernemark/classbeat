import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

// Vitest hands back an empty string for ?raw CSS imports, so the sources are read from disk.
const srcDir = join(import.meta.dirname, '..')
const tokensCss = readFileSync(join(srcDir, 'styles', 'tokens.css'), 'utf8')
const tailwindCss = readFileSync(join(srcDir, 'styles', 'tailwind.css'), 'utf8')

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

// ADR 0013 section 2: every colour lives in tokens.css, nothing else defines one.
const sources: Record<string, string> = {}
for (const path of walk(srcDir)) {
  const name = relative(srcDir, path).split(sep).join('/')
  if (!/\.(css|ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name) || name === 'styles/tokens.css') continue
  sources[name] = readFileSync(path, 'utf8')
}

const COLOUR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(/i

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
}

describe('colour literals', () => {
  it('finds the sources it is meant to scan', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(30)
    expect(Object.keys(sources)).toContain('styles/forms.css')
    expect(sources['styles/forms.css']?.length).toBeGreaterThan(100)
  })

  it('the checker recognises hex, rgb( and hsl(', () => {
    for (const literal of ['#fff', '#A1B2C3', '#a1b2c3d4', 'rgb(0 0 0)', 'rgba(0,0,0,.5)', 'hsl(0 0% 0%)']) {
      expect(COLOUR.test(literal), literal).toBe(true)
    }
    expect(COLOUR.test('var(--cb-text)')).toBe(false)
  })

  it.each(Object.entries(sources))('%s has none', (_path, source) => {
    expect(withoutComments(source)).not.toMatch(COLOUR)
  })

  it('tailwind.css only points at tokens', () => {
    expect(withoutComments(tailwindCss)).not.toMatch(COLOUR)
  })
})

// The other ways to write a colour (UI10, the MU done-when "no colour outside tokens.css"): a CSS
// colour keyword in a colour property or a style object, and a Tailwind palette utility. The
// palette is reset in tailwind.css (`--color-*: initial`), so such a utility would not even paint;
// the guard keeps it from being written. `transparent`, `currentColor` and `inherit` are not colours.
const KEYWORDS =
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(
    ' ',
  )
const KEYWORD = String.raw`\b(?:${KEYWORDS.join('|')})\b`
// CSS: a keyword in the value of a property that takes a colour.
const CSS_PROPERTY = String.raw`(?:color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?|outline(?:-color)?|fill|stroke|stop-color|flood-color|caret-color|accent-color|text-decoration(?:-color)?|box-shadow|text-shadow|column-rule(?:-color)?)`
const CSS_KEYWORD = new RegExp(String.raw`(?:^|[;{\s])${CSS_PROPERTY}\s*:[^;{}]*${KEYWORD}`, 'i')
// ts/tsx: a keyword as the value of a colour key in a style object.
const STYLE_KEYWORD = new RegExp(
  String.raw`\b(?:color|background|backgroundColor|borderColor|outlineColor|fill|stroke|stopColor|caretColor|accentColor|boxShadow|textShadow|outline|border[A-Za-z]*)\s*:\s*['"` + '`' + String.raw`][^'"` + '`' + String.raw`]*${KEYWORD}`,
  'i',
)
// Tailwind arbitrary values: `text-[red]`, `bg-[tomato]`, `[color:red]`.
const ARBITRARY = new RegExp(String.raw`\b[a-z-]+-\[(?:${KEYWORDS.join('|')})\]|\[[a-z-]+:(?:${KEYWORDS.join('|')})\]`, 'i')
const PALETTE =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|decoration|divide|accent|caret|shadow|placeholder)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

function otherColour(name: string, source: string): string | null {
  const code = withoutComments(source)
  if (name.endsWith('.css')) return CSS_KEYWORD.exec(code)?.[0] ?? null
  return STYLE_KEYWORD.exec(code)?.[0] ?? ARBITRARY.exec(code)?.[0] ?? PALETTE.exec(code)?.[0] ?? null
}

describe('colour keywords and palette utilities', () => {
  it('the checker recognises them (a planted colour is found)', () => {
    expect(otherColour('x.css', '.a { color: white; }')).not.toBeNull()
    expect(otherColour('x.css', '.a { border-top: 1px solid red; }')).not.toBeNull()
    expect(otherColour('x.css', '.a { background: linear-gradient(black, var(--cb-bg)); }')).not.toBeNull()
    expect(otherColour('x.tsx', "<div style={{ backgroundColor: 'tomato' }} />")).not.toBeNull()
    expect(otherColour('x.tsx', "<div style={{ boxShadow: '0 0 1px black' }} />")).not.toBeNull()
    expect(otherColour('x.tsx', '<div className="text-[red] p-2" />')).not.toBeNull()
    expect(otherColour('x.tsx', '<div className="[color:tomato]" />')).not.toBeNull()
    expect(otherColour('x.tsx', '<div className="bg-red-500 p-2" />')).not.toBeNull()
    expect(otherColour('x.tsx', '<div className="text-white" />')).not.toBeNull()
    expect(otherColour('x.tsx', '<div className="hover:border-blue-600" />')).not.toBeNull()
  })

  it('does not take tokens, transparent, currentColor or ordinary words for colours', () => {
    expect(otherColour('x.css', '.a { color: var(--cb-text); border: 1px solid transparent; fill: currentColor; }')).toBeNull()
    expect(otherColour('x.css', '.a { white-space: pre-wrap; content: "red"; }')).toBeNull()
    expect(otherColour('x.tsx', '<div className="bg-surface text-muted border-line white-space" />')).toBeNull()
    expect(otherColour('x.tsx', "const color = 'brand'")).toBeNull()
    expect(otherColour('x.tsx', '<div className="w-[40px] text-[0.8rem] bg-[var(--cb-bg)]" style={{ boxShadow: "var(--cb-shadow)" }} />')).toBeNull()
  })

  it.each(Object.entries(sources))('%s has none', (name, source) => {
    expect(otherColour(name, source)).toBeNull()
  })

  it('the page shell files outside src have none either', () => {
    for (const file of [join(srcDir, '..', 'index.html'), join(srcDir, '..', 'public', 'theme-init.js')]) {
      const code = withoutComments(readFileSync(file, 'utf8'))
      expect(code, file).not.toMatch(COLOUR)
      expect(code, file).not.toMatch(/style\s*=/i)
    }
  })
})

// WCAG contrast from the token values (ADR 0013 sections 2 and 10).
function block(css: string, selector: string): string {
  const start = css.indexOf(selector + ' {')
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start))
}

function tokens(css: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of css.matchAll(/--cb-([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)) out[m[1] as string] = m[2] as string
  return out
}

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const dark = tokens(block(tokensCss, ':root'))
const light = { ...dark, ...tokens(block(tokensCss, ":root[data-theme='light']")) }
const system = { ...dark, ...tokens(block(tokensCss, "  :root[data-theme='system']")) }

// Every pair in use, both themes (ADR 0043 section 2): text 4.5:1, the edge of a control and the focus
// ring 3:1. `line` only separates and is held to nothing.
describe('contrast', () => {
  const GROUNDS = ['bg', 'surface', 'raised']
  describe.each([
    ['dark', dark],
    ['light', light],
  ])('%s', (_name, t) => {
    const ratio = (fg: string, bg: string) => contrast(t[fg] as string, t[bg] as string)

    it.each(GROUNDS)('text, muted and ink-as-text (links, outlined buttons) on %s', (bg) => {
      for (const fg of ['text', 'muted', 'brand']) expect(ratio(fg, bg), fg).toBeGreaterThanOrEqual(4.5)
    })

    it('ground text on ink: primary and selected, also under the pointer', () => {
      expect(ratio('on-brand', 'brand')).toBeGreaterThanOrEqual(4.5)
      expect(ratio('on-brand', 'action-hover')).toBeGreaterThanOrEqual(4.5)
    })

    it.each(GROUNDS)('a control edge, the focus ring and progress have 3:1 on %s', (bg) => {
      expect(ratio('brand', bg)).toBeGreaterThanOrEqual(3)
      expect(ratio('text', bg)).toBeGreaterThanOrEqual(3)
    })

    it.each([1, 2, 3, 4, 5, 6, 7])('dark text on zone %i is at least 4.5:1', (zone) => {
      expect(contrast('#141414', t[`zone-${String(zone)}`] as string)).toBeGreaterThanOrEqual(4.5)
    })
  })

  it('the surfaces and ink are the values of ADR 0043', () => {
    const values = (t: Record<string, string>) => ['bg', 'surface', 'raised', 'line', 'text', 'brand', 'on-brand', 'muted'].map((k) => t[k])
    expect(values(light)).toEqual(['#ffffff', '#ffffff', '#efefec', '#c9c9c4', '#141414', '#141414', '#ffffff', '#585855'])
    expect(values(dark)).toEqual(['#151515', '#151515', '#262626', '#444441', '#f7f7f5', '#f7f7f5', '#141414', '#b8b8b4'])
    expect([light['action-hover'], dark['action-hover']]).toEqual(['#3a3a38', '#d9d9d5'])
  })

  it('paper has the light values, whatever the theme (print)', () => {
    const paper = { ...dark, ...tokens(block(tokensCss, '  :root[data-theme]')) }
    for (const key of Object.keys(light)) expect(paper[key], key).toBe(light[key])
  })

  it('the system theme (light device) has the same values as light, for every token key', () => {
    const keys = [...new Set([...Object.keys(light), ...Object.keys(system)])]
    expect(keys.length).toBeGreaterThan(20)
    for (const key of keys) expect(system[key], key).toBe(light[key])
    // The colour-only regex above skips rgb() and alias tokens, so compare the raw declarations too.
    const declarations = (css: string) => [...css.matchAll(/--cb-[a-z0-9-]+:[^;]+;/g)].map((m) => m[0].replace(/\s+/g, ' '))
    const lightBlock = block(tokensCss, ":root[data-theme='light']")
    const systemBlock = block(tokensCss, "  :root[data-theme='system']")
    expect(declarations(systemBlock)).toEqual(declarations(lightBlock))
  })

  it('the zones are the ADR 0013 values: one red for zones 5 to 7', () => {
    expect([dark['zone-5'], dark['zone-6'], dark['zone-7']]).toEqual(['#f0483c', '#f0483c', '#f0483c'])
    expect(dark['zone-1']).toBe('#8e99a8')
  })

  it('controls are 10 px, cards 14 px and cover art keeps its radius (ADR 0043)', () => {
    const root = block(tokensCss, ':root')
    expect(root).toMatch(/--cb-radius-md:\s*0\.625rem;/)
    expect(root).toMatch(/--cb-radius-lg:\s*0\.875rem;/)
    expect(root).toMatch(/--cb-radius-art:\s*0\.25rem;/)
    expect(block(tailwindCss, '@utility edge-control')).toMatch(/border:\s*2px solid var\(--cb-edge\)/)
  })
})

describe('focus ring', () => {
  const appCss = readFileSync(join(srcDir, 'styles', 'app.css'), 'utf8')

  it('is drawn on every focus-visible element except the skip-link target main', () => {
    expect(block(appCss, ':focus-visible')).toMatch(/outline:\s*3px solid var\(--cb-focus\)/)
    expect(block(appCss, '#main-content:focus-visible')).toMatch(/outline:\s*none/)
  })
})

describe('reduced motion', () => {
  it('turns animations and transitions off', () => {
    const start = tailwindCss.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(start).toBeGreaterThanOrEqual(0)
    const rule = tailwindCss.slice(start)
    expect(rule).toMatch(/animation-duration:\s*0\.01ms\s*!important/)
    expect(rule).toMatch(/transition-duration:\s*0\.01ms\s*!important/)
  })

  it('the old teal and amber tokens are gone', () => {
    expect(tokensCss).not.toMatch(/--cb-color-/)
  })
})

// ADR 0043 section 2: titles are Archivo at 68 % and weight 800, and a long Swedish or Danish
// compound must still not scroll a 320 px page sideways.
describe('display titles', () => {
  const typeCss = readFileSync(join(srcDir, 'styles', 'type.css'), 'utf8')

  it('the title rule hyphenates and breaks inside a word as a last resort', () => {
    const rule = block(tailwindCss, '  .font-display')
    expect(rule).toMatch(/font-stretch:\s*var\(--cb-font-stretch-display\)/)
    expect(rule).toMatch(/hyphens:\s*auto/)
    expect(rule).toMatch(/overflow-wrap:\s*anywhere/)
  })

  it('is narrow and 800 at every width, and a page title runs from 44 to 92 px', () => {
    expect(tokensCss.match(/--cb-font-stretch-display:\s*[^;]+;/g)).toEqual(['--cb-font-stretch-display: 68%;'])
    expect(tokensCss).toMatch(/--cb-weight-display:\s*800;/)
    expect(tokensCss).toMatch(/--cb-display-page:\s*clamp\(2\.75rem, [^,]+, 5\.75rem\);/)
    expect(typeCss).toMatch(/\.font-display\.text-4xl \{\s*font-size: var\(--cb-display-page\);/)
  })
})

// The phone's sticky action bar (ADR 0028 section 2): its padding and the spacer under the page both
// count the bottom safe-area inset, so a notched phone never hides the end of the page behind the bar.
describe('sticky action bar space', () => {
  const root = block(tokensCss, ':root')

  it('reads the bottom safe-area inset once, with a 0 fallback', () => {
    expect(root).toMatch(/--cb-safe-bottom:\s*env\(safe-area-inset-bottom,\s*0px\)/)
  })

  it('the bar padding is at least the usual padding and at least the inset', () => {
    expect(root).toMatch(/--cb-bar-pad:\s*max\(var\(--cb-space-4\),\s*var\(--cb-safe-bottom\)\)/)
  })

  it('the spacer is the bar height plus the inset', () => {
    expect(root).toMatch(/--cb-bar-space:\s*calc\(5\.5rem \+ var\(--cb-safe-bottom\)\)/)
  })

  it('tailwind maps both to utilities', () => {
    expect(tailwindCss).toMatch(/--spacing-bar:\s*var\(--cb-bar-space\)/)
    expect(tailwindCss).toMatch(/--spacing-bar-pad:\s*var\(--cb-bar-pad\)/)
  })
})
