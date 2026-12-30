import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// ADR 0043 section 4: to stay clear of a class-performance mode, Rehearse and the class page get no
// full screen, no wake lock and no real-time run. ADR 0042's editor keeps its transports
// (components/editor and preview are not read here).
const root = join(import.meta.dirname, '..', '..')
const WHERE = ['components/ride', 'components/classes', 'components/composer', 'lib/ride', 'hooks/ride']
const files = WHERE.flatMap((dir) =>
  readdirSync(join(root, dir))
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => join(root, dir, name)),
).map((path) => [relative(root, path), readFileSync(path, 'utf8')] as const)

const FORBIDDEN: Record<string, RegExp> = {
  'full screen': /requestFullscreen|webkitRequestFullScreen|fullscreenElement|display-mode: *fullscreen/i,
  'wake lock': /wakeLock/i,
  "a real-time run (the editor's clock and transports)": /useSilentCursor|SilentTransport|components\/editor\/|\.\.\/editor\/|\/preview\//,
}

// What the controls under the ride share with the editor (#1661): the blocks of a draft, its locks, an
// edit kept over a stale answer and the words of a refusal. None of them plays or times anything.
const SHARED = ['lib/editor/blocks.ts', 'lib/editor/overlayMarks.ts', 'lib/editor/pendingEdit.ts', 'components/editor/reasons.ts']
const IMPORT_OF_SHARED = /from '(?:\.\.\/)+(?:lib\/editor|editor|components\/editor)\/(?:blocks|overlayMarks|pendingEdit|reasons)'/g
const read = (source: string) => source.replace(IMPORT_OF_SHARED, '')

describe('no class-performance mode on the class pages', () => {
  it('reads the ride and the class pages', () => {
    expect(files.length).toBeGreaterThan(50)
    expect(files.map(([name]) => name)).toEqual(expect.arrayContaining(['components/ride/useRide.ts', 'components/classes/ClassBody.tsx']))
  })

  it('the checker finds each of them', () => {
    const planted = [
      'document.documentElement.requestFullscreen()',
      "navigator.wakeLock.request('screen')",
      "import { useSilentCursor } from '../editor/useSilentCursor'",
    ]
    Object.values(FORBIDDEN).forEach((pattern, i) => expect(planted[i]).toMatch(pattern))
  })

  it.each(Object.entries(FORBIDDEN))('has no %s', (_, pattern) => {
    expect(files.filter(([, source]) => pattern.test(read(source))).map(([name]) => name)).toEqual([])
  })

  it('shares only modules of the editor that play and time nothing', () => {
    expect(read("import { useSilentCursor } from '../editor/useSilentCursor'")).toContain('useSilentCursor')
    for (const name of SHARED) {
      const source = readFileSync(join(root, name), 'utf8')
      expect(source, name).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|performance\.now|\/preview\/|[tT]ransport|use[A-Z]\w*\(/)
      const from = [...source.matchAll(/from '\.[^']*\/([^'/]+)'/g)].map((m) => m[1])
      expect(from.filter((n) => !['blocks', 'decode', 'classEdits', 'en'].includes(n ?? '')), name).toEqual([])
    }
  })

  // The edits of its parts ask (hooks/ride): they are the instructor's own presses, never a rehearsal's.
  const ASKS = /\bfetch\(|XMLHttpRequest|sendBeacon|EventSource|api\/client/
  const PLAYS = /new Audio\(|<audio/
  const found = (all: readonly (readonly [string, string])[]) =>
    all.filter(([name, source]) => name.includes('ride') && (PLAYS.test(source) || (ASKS.test(source) && !name.startsWith('hooks/ride/')))).map(([name]) => name)

  it('the ride asks the server for nothing, and nothing of it plays a recording', () => {
    expect(found(files)).toEqual([])
  })

  it('finds either where it is planted; only the edits may ask', () => {
    const planted = ['hooks/ride/x.ts', 'components/ride/x.tsx'].flatMap((name) => [[name, "fetch('/api/x')"], [name, "new Audio('x')"], [name, '<audio src="x" />']] as const)
    expect(found(planted)).toEqual(['hooks/ride/x.ts', 'hooks/ride/x.ts', 'components/ride/x.tsx', 'components/ride/x.tsx', 'components/ride/x.tsx'])
  })
})
