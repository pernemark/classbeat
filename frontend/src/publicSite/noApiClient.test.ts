import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runtimeImports, srcPathOf } from './importScan'
import { LISTED_PATHS } from './publicPaths'

// ADR 0030 section 8: what the build-time prerender renders loads no API client, so it can never
// start a request. The guard reads the files it names and checks what each imports directly.
//
// Named exemptions, not scanned: the shell (components/shell), `SupportLink` and `useSupportAddress`
// (components/SupportLink.tsx). They call the API only from effects, which do not run in the
// prerender, so Help, Privacy and Terms render without a support address and the client fills it in
// after takeover. A second one, `components/plans/PricingPlans.tsx` (the Plans page, #950), reads the
// public plan catalogue from an effect the same way: the prerender holds its words and dashes, and the
// numbers arrive after takeover.

const srcDir = join(import.meta.dirname, '..')

/** Modules under src/api that hold only types and pure helpers. */
const PURE_API = ['api/draftTypes']

/** The page module of each listed path. A new path must name its module here, or the test fails. */
const PAGE_MODULES: Readonly<Record<string, readonly string[]>> = {
  '': ['pages/LandingPage.tsx'],
  '/privacy': ['pages/PrivacyPage.tsx'],
  '/terms': ['pages/TermsPage.tsx'],
  '/help': ['pages/HelpPage.tsx'],
  '/how-it-works': ['pages/HowItWorksPage.tsx'],
  '/features': ['pages/FeaturesPage.tsx'],
  '/pricing': ['pages/PricingPage.tsx'],
  '/terms-draft': ['pages/LegalDraftPages.tsx'],
  '/privacy-draft': ['pages/LegalDraftPages.tsx'],
  '/refunds': ['pages/LegalDraftPages.tsx'],
  '/sub-processors': ['pages/LegalDraftPages.tsx'],
  '/examples': ['pages/ExamplesPage.tsx'],
  '/examples/hill-challenge': ['pages/ExamplePage.tsx'],
  '/examples/90s-dance-intervals': ['pages/ExamplePage.tsx'],
  '/examples/endurance-ride': ['pages/ExamplePage.tsx'],
  '/examples/running-intervals': ['pages/ExamplePage.tsx'],
}

/** Content components of the pages, and the chart components they draw. */
const CONTENT_DIRS = ['publicSite', 'components/landing', 'components/publicPages', 'components/examples', 'pages/legal', 'pages/legalDraft']
const CHART_FILES = [
  'components/classes/MiniProfile.tsx',
  'components/classes/ProfileChart.tsx',
  'components/classes/SongStrip.tsx',
  'components/classes/ZoneTime.tsx',
  'components/classes/zoneClasses.ts',
]

function sourcesIn(dir: string): string[] {
  return readdirSync(join(srcDir, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourcesIn(path)
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name) ? [path.split(sep).join('/')] : []
  })
}

/** The API client modules a file imports directly at run time. */
function apiClientImports(file: string, source: string): string[] {
  return runtimeImports(source)
    .map((specifier) => srcPathOf(file, specifier))
    .filter((path): path is string => path !== null && path.startsWith('api/'))
    .filter((path) => !PURE_API.includes(path.replace(/\.(ts|tsx)$/, '')))
}

const guarded = [
  ...new Set([...CONTENT_DIRS.flatMap(sourcesIn), ...CHART_FILES, ...Object.values(PAGE_MODULES).flat()]),
]

describe('the prerendered pages load no API client', () => {
  it('names a page module for every listed path', () => {
    expect(Object.keys(PAGE_MODULES).sort()).toEqual([...LISTED_PATHS].sort())
  })

  it('guards the files that exist', () => {
    expect(guarded.length).toBeGreaterThan(8)
    for (const file of guarded) expect(readFileSync(join(srcDir, file), 'utf8').length).toBeGreaterThan(0)
  })

  it.each(guarded)('%s imports nothing from src/api but pure types', (file) => {
    expect(apiClientImports(file, readFileSync(join(srcDir, file), 'utf8'))).toEqual([])
  })
})

// The guard above reads what a file imports directly. The Landing holds a box for personal text (#1663, ADR 0043
// section 6), so everything it reaches is followed too. One module is where the walk stops: the session the
// router and the shell share, which asks who is signed in and knows nothing of the page.
const SHARED = ['auth/SessionContext']

/** The chains from `start` to an API client module, through the source files `read` gives. */
function apiChains(start: string, read: (path: string) => { file: string; source: string } | null): string[] {
  const seen = new Set<string>()
  const found: string[] = []
  const walk = (path: string, chain: string[]) => {
    const name = path.replace(/\.(ts|tsx)$/, '')
    if (seen.has(name) || SHARED.includes(name) || PURE_API.includes(name)) return
    seen.add(name)
    const here = [...chain, name]
    if (name.startsWith('api/')) {
      found.push(here.join(' > '))
      return
    }
    const module = read(name)
    if (module === null) return
    for (const specifier of runtimeImports(module.source)) {
      const next = srcPathOf(module.file, specifier)
      if (next !== null) walk(next, here)
    }
  }
  walk(start, [])
  return found
}

function readModule(name: string): { file: string; source: string } | null {
  for (const file of [`${name}.tsx`, `${name}.ts`, `${name}/index.ts`]) {
    if (existsSync(join(srcDir, file))) return { file, source: readFileSync(join(srcDir, file), 'utf8') }
  }
  if (/\.(json|css|svg|png|webp|avif|jpg)$/.test(name)) return null
  throw new Error(`cannot find ${name}`)
}

describe('the Landing', () => {
  it('reaches no API client through anything it imports', () => {
    expect(apiChains('pages/LandingPage', readModule)).toEqual([])
  })

  it('is followed through the start page pieces it shares', () => {
    const reached: string[] = []
    apiChains('pages/LandingPage', (name) => {
      reached.push(name)
      return readModule(name)
    })
    expect(reached).toEqual(expect.arrayContaining(['components/start/ReadWords', 'components/start/StartRide', 'lib/rideSketch', 'lib/waitingWords']))
  })

  it('would be caught reaching one two steps away', () => {
    const files: Record<string, string> = {
      'pages/A': "import { b } from '../lib/b'",
      'lib/b': "import type { T } from '../api/types'\nexport { c } from './c'",
      'lib/c': "const send = () => import('../api/jobs')",
    }
    expect(apiChains('pages/A', (name) => ({ file: `${name}.ts`, source: files[name] ?? '' }))).toEqual(['pages/A > lib/b > lib/c > api/jobs'])
  })

  it('makes no request of its own', () => {
    for (const file of ['pages/LandingPage.tsx', ...sourcesIn('components/landing'), 'lib/waitingWords.ts', 'lib/dayStore.ts']) {
      expect(readFileSync(join(srcDir, file), 'utf8'), file).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|new Image\(/)
    }
  })
})

describe('the scan', () => {
  const file = 'components/landing/X.tsx'

  it('flags a value import, a side-effect import, a re-export and a dynamic import from src/api', () => {
    const source = [
      "import { getSession } from '../../api/auth'",
      "import '../../api/client'",
      "export { listClasses } from '../../api/classes'",
      "const later = import('../../api/jobs')",
    ].join('\n')
    expect(apiClientImports(file, source)).toEqual([
      'api/auth',
      'api/client',
      'api/classes',
      'api/jobs',
    ])
  })

  it('flags a multi-line import and an inline type specifier', () => {
    const source = "import {\n  a,\n  b,\n} from '../../api/plan'\nimport { type Song } from '../../api/songs'"
    expect(apiClientImports(file, source)).toEqual(['api/plan', 'api/songs'])
  })

  it('allows type-only imports, the pure draftTypes, other folders, packages and comments', () => {
    const source = [
      "import type { Song } from '../../api/songs'",
      "export type { Draft } from '../../api/classes'",
      "import { isRunningDraft, type DraftSegment } from '../../api/draftTypes'",
      "import { useT } from '../../i18n/I18n'",
      "import { Flame } from 'lucide-react'",
      "// import { getSession } from '../../api/auth'",
      "/* import { logout } from '../../api/auth' */",
    ].join('\n')
    expect(apiClientImports(file, source)).toEqual([])
  })

  it('catches the shell-style import in a guarded place, so only the named files may have it', () => {
    expect(apiClientImports('components/shell/AppShell.tsx', "import { logout } from '../../api/auth'")).toEqual(['api/auth'])
    const support = readFileSync(join(srcDir, 'components/SupportLink.tsx'), 'utf8')
    expect(apiClientImports('components/SupportLink.tsx', support)).toEqual(['api/plan'])
  })
})

describe('react-dom/server', () => {
  it('is imported only by the prerender, never by code the client bundle loads', () => {
    const users = sourcesIn('.')
      .filter((file) => /react-dom\/server/.test(readFileSync(join(srcDir, file), 'utf8')))
      .map((file) => relative('.', file).split(sep).join('/'))
    expect(users).toEqual(['prerender/renderPage.tsx'])
  })
})
