import { act, fireEvent, render, screen } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lazy, Suspense } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../i18n/I18n'
import { installChunkReload, resetChunkReload } from '../lib/chunkReload'
import { Link, RouterProvider, useRouter } from '../router/Router'
import { ChunkBoundary } from './ChunkBoundary'

// #1663: a page whose chunk does not load is never blank. The real chunks are e2e/tests/chunk-failures.spec.ts.

const reloadPage = vi.hoisted(() => vi.fn())
vi.mock('../lib/reloadPage', () => ({ reloadPage }))

const target = new EventTarget()
const reload = vi.fn()
let stored = new Map<string, string>()
installChunkReload({
  target,
  storage: () => ({ getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => void stored.set(k, v) }),
  reload,
  now: () => Date.now(),
})

function missing() {
  return lazy(() => {
    const error = new TypeError('Failed to fetch dynamically imported module')
    target.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload: error }))
    return Promise.reject<{ default: () => null }>(error)
  })
}
const wait = () => act(() => new Promise((resolve) => setTimeout(resolve, 80)))

function Page({ gone: Gone }: { gone: ReturnType<typeof missing> }) {
  const { path } = useRouter()
  return path === '/classes' ? <Gone /> : <p>another page</p>
}
function show(gone: ReturnType<typeof missing>) {
  window.history.replaceState(null, '', '/en/classes')
  return render(
    <I18nProvider initial="en">
      <RouterProvider>
        <Link to="/music">Music</Link>
        <ChunkBoundary>
          <Suspense fallback={<p>waiting</p>}>
            <Page gone={gone} />
          </Suspense>
        </ChunkBoundary>
      </RouterProvider>
    </I18nProvider>,
  )
}

beforeEach(() => {
  stored = new Map()
  reload.mockClear()
  reloadPage.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  resetChunkReload()
})

describe('a part of the page that does not load', () => {
  it('says only "Loading" while the page reloads by itself', async () => {
    show(missing())
    expect(await screen.findByText('Loading')).toBeInTheDocument()
    await wait()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Loading')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says so when it does not, offers the reload, and gives way to the next page', async () => {
    stored.set('classbeat.chunkReloadAt', String(Date.now()))
    show(missing())
    await wait()
    expect(reload).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toHaveTextContent('This could not be loaded.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(reloadPage).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('link', { name: 'Music' }))
    expect(await screen.findByText('another page')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('hides no other error', async () => {
    const Broken = lazy(() => Promise.reject<{ default: () => null }>(new Error('a bug')))
    await expect(
      (async () => {
        show(Broken)
        await wait()
      })(),
    ).rejects.toThrow('a bug')
  })
})

// Every dynamic import of the app, and what stands in its place when it does not load. A new one is decided here.
const PAGE = 'the boundary in App.tsx, around every page'
const OWN = 'a boundary of its own: the page stays around it (#1688)'
const IMPORTS: Readonly<Record<string, string>> = {
  'App.tsx': PAGE,
  'pages/AccountPage.tsx': PAGE,
  'pages/ClassPage.tsx': PAGE,
  'components/account/connections/PlayerRow.tsx': PAGE,
  'components/player/playerParts.tsx': OWN,
  'components/connect/MowlSignIn.tsx': PAGE,
  'components/landing/loadReader.ts': 'the example ride (ownChunk, useReader)',
  'i18n/catalogues.ts': 'English (loadCatalogue)',
}

describe('the dynamic imports', () => {
  const src = join(import.meta.dirname, '..')
  it('are the ones whose failure is accounted for', () => {
    const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|^test\/|^prerender\//.test(file))
      .filter((file) => /(?<!typeof )\bimport\(/.test(readFileSync(join(src, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')))
    expect(found.sort()).toEqual(Object.keys(IMPORTS).sort())
  })

  it('of the small parts have a boundary of their own', () => {
    const parts = readFileSync(join(src, 'components/player/playerParts.tsx'), 'utf8')
    expect(parts).toMatch(/<ChunkBoundary>\s*<Suspense fallback=\{null\}>\{children\}<\/Suspense>\s*<\/ChunkBoundary>/)
    expect(parts.match(/<Part>/g)).toHaveLength(parts.match(/= lazy\(/g)!.length)
  })

  it('of the pages are inside the boundary', () => {
    expect(readFileSync(join(src, 'App.tsx'), 'utf8')).toMatch(/<ChunkBoundary>\s*<Suspense [^\n]*>\s*<Routes \/>\s*<\/Suspense>\s*<\/ChunkBoundary>/)
  })
})
