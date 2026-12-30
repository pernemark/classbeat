import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_RELOADS, RELOAD_KEY, RELOAD_WINDOW_MS, installChunkReload, isChunkFailure, isReloading, ownChunk, resetChunkReload } from './chunkReload'

// A failed page chunk (`vite:preloadError`) reloads the page once instead of leaving it blank; a
// second failure inside the window, or no session storage, surfaces the error instead (`ChunkBoundary` shows it).

function memoryStore() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value)
    },
  }
}

function setup(storage: () => ReturnType<typeof memoryStore> | null, save?: () => () => void) {
  const target = new EventTarget()
  const reload = vi.fn()
  let clock = 1_000_000
  installChunkReload({
    target,
    storage,
    reload,
    now: () => clock,
    save,
  })
  /** What Vite does with a chunk that does not load: it announces the error, then throws it to the importer. */
  const chunk = (): Promise<never> => {
    const error = new TypeError('Failed to fetch dynamically imported module')
    target.dispatchEvent(Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: error }))
    return Promise.reject(error)
  }
  /** Whether the page was reloaded for a failed chunk that its importer does not handle. */
  const fail = async () => {
    const before = reload.mock.calls.length
    const error: unknown = await chunk().catch((e: unknown) => e)
    expect(isChunkFailure(error)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    const reloaded = reload.mock.calls.length > before
    expect(isReloading()).toBe(reloaded)
    resetChunkReload()
    return reloaded
  }
  return {
    reload,
    chunk,
    fail,
    advance: (ms: number) => {
      clock += ms
    },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  resetChunkReload()
  vi.useRealTimers()
})

describe('installChunkReload', () => {
  it('reloads once on a failed chunk', async () => {
    const store = memoryStore()
    const page = setup(() => store)
    expect(await page.fail()).toBe(true)
    expect(page.reload).toHaveBeenCalledTimes(1)
    expect(store.getItem(RELOAD_KEY)).toBe('1000000')
  })

  it('reloads once for two chunks that fail together', async () => {
    const store = memoryStore()
    const page = setup(() => store)
    await Promise.allSettled([page.chunk(), page.chunk()])
    await vi.advanceTimersByTimeAsync(0)
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  it('lets a second failure inside the window surface, and reloads again after it', async () => {
    const store = memoryStore()
    const page = setup(() => store)
    await page.fail()
    page.advance(RELOAD_WINDOW_MS - 1)
    expect(await page.fail()).toBe(false)
    expect(page.reload).toHaveBeenCalledTimes(1)
    page.advance(1)
    expect(await page.fail()).toBe(true)
    expect(page.reload).toHaveBeenCalledTimes(2)
  })

  it('does not reload for a chunk its importer does without, nor count it, and still does for another at the same time (#1663)', async () => {
    const store = memoryStore()
    const page = setup(() => store)
    await expect(ownChunk(page.chunk)).rejects.toThrow('Failed to fetch')
    await vi.advanceTimersByTimeAsync(0)
    expect(page.reload).not.toHaveBeenCalled()
    expect(store.getItem(RELOAD_KEY)).toBeNull()
    await Promise.allSettled([ownChunk(page.chunk), page.chunk()])
    await vi.advanceTimersByTimeAsync(0)
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  it('looks at the page when the chunk fails, and saves only before a reload', async () => {
    const store = memoryStore()
    const saved: string[] = []
    let box = 'two climbs'
    const page = setup(() => store, () => {
      const seen = box
      return () => saved.push(seen)
    })
    await expect(ownChunk(page.chunk)).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(0)
    expect(saved).toEqual([])
    const failing = page.fail()
    box = '' // the page has changed over by the time it reloads
    await failing
    expect(saved).toEqual(['two climbs'])
    box = 'more'
    await page.fail() // inside the window: no reload
    expect(saved).toEqual(['two climbs'])
  })

  it('never reloads without session storage', async () => {
    for (const storage of [
      () => null,
      () => {
        throw new Error('blocked')
      },
    ]) {
      const page = setup(storage)
      expect(await page.fail()).toBe(false)
      expect(page.reload).not.toHaveBeenCalled()
    }
  })

  it('stops reloading after MAX_RELOADS in one session, however far apart the failures are', async () => {
    const store = memoryStore()
    const page = setup(() => store)
    for (let i = 0; i < MAX_RELOADS; i += 1) {
      expect(await page.fail()).toBe(true)
      page.advance(RELOAD_WINDOW_MS)
    }
    expect(await page.fail()).toBe(false)
    expect(page.reload).toHaveBeenCalledTimes(MAX_RELOADS)
  })
})
