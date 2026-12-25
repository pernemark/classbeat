import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withoutComments } from '../test/withoutComments'

// Issue #1658 (ADR 0043 section 2): a component or stylesheet names the job a colour does, never the
// raw heat line, glow, brand colour or stage, so that the look is changed in tokens.css alone.
const srcDir = join(import.meta.dirname, '..')
const tokensCss = readFileSync(join(srcDir, 'styles', 'tokens.css'), 'utf8')

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

const sources = walk(srcDir)
  .map((path) => [relative(srcDir, path).split(sep).join('/'), path] as const)
  .filter(([name]) => /\.(css|ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name))
  .filter(([name]) => name !== 'styles/tokens.css' && !name.startsWith('i18n/'))
  .map(([name, path]) => [name, readFileSync(path, 'utf8')] as const)

const RAW = 'heat|glow|brand|on-brand|on-heat|stage'
// A custom property (`--cb-heat-to`, `--color-stage-grid`, `--shadow-glow`) or a utility (`bg-heat/40`, `text-on-brand`).
const RAW_NAME = new RegExp(
  String.raw`--(?:cb|color|shadow)-(?:${RAW})(?![a-z])|(?<![\w-])(?:bg|text|border|outline|ring|fill|stroke|from|via|to|shadow|decoration|accent|caret|divide|placeholder)(?:-(?:[trblxyse]{1,2}|offset))?-(?:${RAW})(?![a-z])`,
)

// A token's name put together at run time is one the patterns above cannot read, so only these files
// may do it, each for a reason that bounds what the name can be.
const BUILT_NAME = /--(?:cb|color|shadow)-[a-z0-9-]*(?:\$\{|['"]\s*\+)/
const BUILDS_NAMES: Record<string, string> = {
  'components/auth/ProviderButton.tsx': "the providers' own logo colours: its callers pass the Google and Microsoft tokens only",
  'components/classes/RevisionView.tsx': "a zone's colour, from a number held to 1 to 7",
}

describe('the raw look tokens', () => {
  it('the checker finds them, and only them', () => {
    for (const planted of [
      'var(--cb-heat)',
      'var(--cb-heat-to)',
      'var(--cb-glow)',
      'var(--cb-brand)',
      'var(--cb-on-brand)',
      'var(--cb-stage-text)',
      'className="bg-heat/40"',
      'className="hover:shadow-glow"',
      'className="sm:border-heat"',
      'className="text-on-brand"',
      'className="fill-stage-muted"',
      'className="[&>div]:bg-brand"',
      'className="aria-[current=true]:border-l-brand"',
    ]) {
      expect(RAW_NAME.test(planted), planted).toBe(true)
    }
    for (const fine of ['className="glow-card brand-link brand-icon"', '.hero__glow', 'var(--cb-tab-text)', "stage: 'design'", 'job-stage']) {
      expect(RAW_NAME.test(fine), fine).toBe(false)
    }
  })

  it('scans the components and stylesheets', () => {
    expect(sources.length).toBeGreaterThan(100)
    expect(sources.map(([name]) => name)).toEqual(expect.arrayContaining(['styles/motion.css', 'components/ui/button.tsx']))
  })

  it.each(sources)('%s names jobs only', (name, source) => {
    expect(RAW_NAME.exec(withoutComments(name, source))?.[0]).toBeUndefined()
  })

  it('finds a raw name where a comment stripper is easily fooled', () => {
    const planted = "const route = '/admin/*'\nconst x = 'bg-heat'\n/* end */\n"
    expect(RAW_NAME.test(withoutComments('a.ts', planted))).toBe(true)
    // The same in the two files that once hid lines from this guard.
    for (const name of ['App.tsx', 'api/auth.ts']) {
      const source = sources.find(([found]) => found === name)?.[1] ?? ''
      expect(RAW_NAME.test(withoutComments(name, `${source}\nexport const planted = 'bg-heat'\n/* end */\n`)), name).toBe(true)
    }
  })

  it('lets only the named files put a token name together at run time', () => {
    expect(BUILT_NAME.test('`var(--cb-${token})`')).toBe(true)
    expect(BUILT_NAME.test("'var(--cb-' + token + ')'")).toBe(true)
    expect(BUILT_NAME.test("'var(--cb-text)'")).toBe(false)
    const built = sources.filter(([name, source]) => BUILT_NAME.test(withoutComments(name, source))).map(([name]) => name)
    expect(built.sort()).toEqual(Object.keys(BUILDS_NAMES).sort())
  })
})

// Each job is ink or ground (ADR 0043 section 2): only the zones have colour.
describe('the job tokens', () => {
  const jobs: Record<string, string[]> = {
    brand: ['action', 'action-solid', 'action-outline', 'selected', 'plan', 'progress', 'meter', 'focus', 'link', 'edge', 'edge-hover', 'tab-text', 'own', 'mark', 'highlight'],
    'on-brand': ['on-action', 'on-action-solid', 'on-selected', 'on-plan', 'on-own', 'on-mark', 'on-highlight'],
    raised: ['panel'],
    line: ['panel-track', 'ride-grid', 'ride-bar'],
    text: ['panel-ink', 'ride-ink'],
    muted: ['panel-label', 'ride-label'],
    // The ride stands on the page's own colours (ADR 0043 section 2).
    surface: ['ride-ground'],
  }

  it.each(Object.entries(jobs).flatMap(([raw, names]) => names.map((name) => [name, raw] as const)))(
    '--cb-%s is --cb-%s, declared once',
    (name, raw) => {
      const declared = [...tokensCss.matchAll(new RegExp(String.raw`^\s*--cb-${name}:\s*([^;]+);`, 'gm'))].map((m) => m[1])
      expect(declared).toEqual([`var(--cb-${raw})`])
    },
  )
})
