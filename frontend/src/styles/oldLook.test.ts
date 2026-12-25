import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withoutComments } from '../test/withoutComments'

// ADR 0043 section 2: the violet look is removed, not renamed. Its colours and token names, the
// gradients, the glow and the soft shadows must not come back in the frontend or in the mails.
const root = join(import.meta.dirname, '..', '..', '..')

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

const files = [
  ...walk(join(root, 'frontend', 'src')),
  ...walk(join(root, 'frontend', 'public')),
  join(root, 'frontend', 'index.html'),
  join(root, 'scripts', 'email-logo.svg'),
  ...walk(join(root, 'backend', 'src', 'classbeat', 'emails')),
]
  .filter((path) => /\.(css|ts|tsx|js|html|svg|py)$/.test(path) && !/\.test\.tsx?$/.test(path))
  .map((path) => [relative(root, path).split(sep).join('/'), readFileSync(path, 'utf8')] as const)

// The palette of the night studio and of the mails before #1658, the heat line and its pink, the old
// status colours, the charcoal stage and the old favicon.
const OLD_HEX = [
  '0a0910 14121b 1e1b27 2b2836 f6f4fa aba6ba b9a2ff efecf5 e3dfeb 15121c 5c576d',
  '6d4aff a12fc4 d61a72 5a36e0',
  '3ddc97 192a2a ffb547 302620 ff7a7a 301e26 0f7a4a e1f5ea 9a5b00 fcefd6 b32d24 fbe0dd',
  '26272b 383a42 eceef2 a3a8b5',
  '5b4bdb f3f2fa 1f2230 6a6f85 e1e0ee 1f6f78',
]
  .join(' ')
  .split(' ')

const rgbOf = (hex: string): string => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return String.raw`rgba?\(\s*${String(r)}[\s,]+${String(g)}[\s,]+${String(b)}\b`
}

const OLD_COLOUR = new RegExp([`#(?:${OLD_HEX.join('|')})`, ...OLD_HEX.map(rgbOf), 'rgb\\(161 47 196', 'rgb\\(21 18 28'].join('|'), 'i')

const OLD_NAMES = String.raw`heat|glow|tab-mark|stage|ok-soft|warn-soft|bad-soft`
const OLD_TOKEN = new RegExp(
  [
    String.raw`--(?:cb|color)-(?:${OLD_NAMES}|ok|warn|bad)(?![a-z])`,
    String.raw`--cb-(?:shadow|logo|action-lift|plan-lift|progress-lift|focus-lift|mark-lift|highlight-lift)(?![a-z])`,
    String.raw`(?<![\w-])(?:bg|text|border|outline|ring|fill|stroke|from|via|to)-(?:heat|tab-mark|ok|warn|bad|ok-soft|warn-soft|bad-soft)(?![\w-])`,
    String.raw`(?<![\w-])shadow-(?:card|glow|lift)\b`,
    String.raw`\b(?:linear|radial|conic)Gradient\b`,
  ].join('|'),
)

// The one gradient that is not paint: the hatching of a crossfade on the Spotify timeline, in the
// colour of a line.
const PLAIN_GRADIENTS: Record<string, number> = {
  'frontend/src/components/editor/spotify/SpotifyTimeline.tsx': 1,
}

describe('the old look', () => {
  it('the checker finds it', () => {
    for (const planted of ['#6D4AFF', 'rgb(161 47 196 / 0.55)', 'rgba(109, 74, 255, 1)', '#5b4bdb']) expect(OLD_COLOUR.test(planted), planted).toBe(true)
    for (const planted of ['var(--cb-heat-to)', 'var(--cb-glow)', 'var(--cb-ok)', '--color-bad-soft', 'bg-warn-soft', 'text-bad', 'shadow-card', 'shadow-lift-mark', '<linearGradient id="a">']) {
      expect(OLD_TOKEN.test(planted), planted).toBe(true)
    }
    for (const fine of ['#141414', 'rgb(20 20 20 / 0.5)', 'var(--cb-tab-text)', 'className="glow-card text-text"', 'tone="bad"', 'to-do']) {
      expect(OLD_COLOUR.test(fine) || OLD_TOKEN.test(fine), fine).toBe(false)
    }
  })

  it('scans the frontend and the mails', () => {
    expect(files.length).toBeGreaterThan(200)
    expect(files.map(([name]) => name)).toEqual(
      expect.arrayContaining(['frontend/public/favicon.svg', 'backend/src/classbeat/emails/theme.py', 'scripts/email-logo.svg']),
    )
  })

  it('finds it behind a /* or // that is not a comment', () => {
    for (const [name, source] of [
      ['a.ts', "const route = '/admin/*'\nconst x = '#6d4aff'\n/* end */\n"],
      ['a.tsx', 'export const A = () => <p>// bg-warn-soft</p>\n'],
      ['a.ts', 'const t = `https://x.test/* var(--cb-glow)`\n/* end */\n'],
      ['a.css', ".a::after { content: '/*'; }\n.b { color: #6d4aff; }\n/* end */\n"],
    ] as const) {
      const code = withoutComments(name, source)
      expect(OLD_COLOUR.test(code) || OLD_TOKEN.test(code), source).toBe(true)
    }
  })

  it.each(files)('%s holds none of it', (name, source) => {
    const code = withoutComments(name, source)
    expect(OLD_COLOUR.exec(code)?.[0]).toBeUndefined()
    expect(OLD_TOKEN.exec(code)?.[0]).toBeUndefined()
    expect([...code.matchAll(/(?:linear|radial|conic)-gradient\(/g)]).toHaveLength(PLAIN_GRADIENTS[name] ?? 0)
  })
})
