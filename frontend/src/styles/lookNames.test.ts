import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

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
  .filter(([name]) => name !== 'styles/tokens.css' && name !== 'styles/tailwind.css' && !name.startsWith('i18n/'))
  .map(([name, path]) => [name, readFileSync(path, 'utf8')] as const)

const RAW = 'heat|glow|brand|on-brand|on-heat|stage'
// A custom property (`--cb-heat-to`, `--color-stage-grid`, `--shadow-glow`) or a utility (`bg-heat/40`, `text-on-brand`).
const RAW_NAME = new RegExp(
  String.raw`--(?:cb|color|shadow)-(?:${RAW})(?![a-z])|(?<![\w-])(?:bg|text|border|outline|ring|fill|stroke|from|via|to|shadow|decoration|accent|caret|divide|placeholder)(?:-(?:[trblxyse]{1,2}|offset))?-(?:${RAW})(?![a-z])`,
)

const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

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
    for (const fine of ['className="glow-card brand-link brand-icon"', '.flywheel__glow', 'var(--cb-tab-mark)', "stage: 'design'", 'job-stage']) {
      expect(RAW_NAME.test(fine), fine).toBe(false)
    }
  })

  it('scans the components and stylesheets', () => {
    expect(sources.length).toBeGreaterThan(100)
    expect(sources.map(([name]) => name)).toEqual(expect.arrayContaining(['styles/motion.css', 'components/ui/button.tsx']))
  })

  it.each(sources)('%s names jobs only', (_name, source) => {
    expect(RAW_NAME.exec(withoutComments(source))?.[0]).toBeUndefined()
  })
})

// The look of each job until ADR 0043 changes it: the change of names kept every value.
describe('the job tokens', () => {
  const jobs: Record<string, string[]> = {
    heat: ['action', 'action-frame', 'plan', 'meter', 'edge', 'mark', 'logo'],
    'heat-from': ['meter-from'],
    'heat-mid': ['meter-mid'],
    'heat-to': ['meter-to'],
    'on-heat': ['on-action', 'on-plan', 'on-mark'],
    glow: ['action-lift', 'plan-lift', 'progress-lift', 'focus-lift', 'mark-lift', 'highlight-lift'],
    brand: ['action-solid', 'action-outline', 'selected', 'progress', 'focus', 'link', 'edge-hover', 'tab-text', 'own', 'highlight'],
    'on-brand': ['on-action-solid', 'on-danger', 'on-selected', 'on-own', 'on-highlight'],
    stage: ['panel'],
    'stage-grid': ['panel-track'],
    'stage-text': ['panel-ink'],
    'stage-muted': ['panel-label'],
    // The ride stands on the page's own colours (ADR 0043 section 2).
    surface: ['ride-ground'],
    line: ['ride-grid', 'ride-bar'],
    text: ['ride-ink'],
    muted: ['ride-label'],
  }

  it.each(Object.entries(jobs).flatMap(([raw, names]) => names.map((name) => [name, raw] as const)))(
    '--cb-%s is --cb-%s, declared once',
    (name, raw) => {
      const declared = [...tokensCss.matchAll(new RegExp(String.raw`^\s*--cb-${name}:\s*([^;]+);`, 'gm'))].map((m) => m[1])
      expect(declared).toEqual([`var(--cb-${raw})`])
    },
  )
})
