// A page chunk that fails to load (a network change aborts the request, or a deploy replaced the
// chunk) would leave the app blank: React.lazy keeps the rejected import. Vite announces the
// failure as `vite:preloadError`; the page then reloads once, which fetches the chunk (or the new
// index.html) again. A second failure within RELOAD_WINDOW_MS is left to surface, and without
// session storage there is no reload at all, so a chunk that is really gone never loops, and a session reloads at most MAX_RELOADS times.
// What surfaces is shown by `components/ChunkBoundary`, never a blank page.
//
// An importer that can do without its chunk says so with `ownChunk`: that failure never reloads the page (#1663).
// It is told by the error itself, which Vite announces first and the importer catches a moment later.

export const RELOAD_KEY = 'classbeat.chunkReloadAt'
export const RELOAD_WINDOW_MS = 10_000
/** A session reloads for failed chunks at most this often, however far apart: a chunk that stays broken must not loop for ever. */
export const RELOAD_KEY_COUNT = 'classbeat.chunkReloadCount'
export const MAX_RELOADS = 3

type Store = Pick<Storage, 'getItem' | 'setItem'>

const failures = new WeakSet<object>()
const owned = new WeakSet<object>()
let leaving = false

/** An import whose failure its caller handles: the page is never reloaded for it. */
export async function ownChunk<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (typeof error === 'object' && error !== null) owned.add(error)
    throw error
  }
}

/** Whether `error` is a chunk that did not load, as Vite announced it. */
export function isChunkFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && failures.has(error)
}

/** Whether the page is on its way out: a reload has been asked for. */
export function isReloading(): boolean {
  return leaving
}

/** Whether a failed chunk should reload the page now; records the reload when it should. */
export function shouldReload(storage: () => Store | null, now: number): boolean {
  try {
    const store = storage()
    if (store === null) return false
    const last = Number(store.getItem(RELOAD_KEY))
    if (store.getItem(RELOAD_KEY) !== null && now - last >= 0 && now - last < RELOAD_WINDOW_MS) return false
    const count = Number(store.getItem(RELOAD_KEY_COUNT))
    if (Number.isFinite(count) && count >= MAX_RELOADS) return false
    store.setItem(RELOAD_KEY, String(now))
    store.setItem(RELOAD_KEY_COUNT, String(Number.isFinite(count) ? count + 1 : 1))
    return true
  } catch {
    return false // storage blocked: no reload guard, so no reload
  }
}

export function installChunkReload(deps: {
  target: Pick<Window, 'addEventListener'>
  storage: () => Store | null
  reload: () => void
  now: () => number
  /** Looks at the page when a chunk fails; what it returns runs just before a reload. */
  save?: () => () => void
}): void {
  deps.target.addEventListener('vite:preloadError', (event) => {
    const error = (event as Event & { payload?: unknown }).payload
    if (typeof error === 'object' && error !== null) failures.add(error)
    const keep = deps.save?.()
    // The importer catches the error in this same turn, so by the next one it is known whose it is.
    setTimeout(() => {
      if (leaving || (typeof error === 'object' && error !== null && owned.has(error))) return
      if (!shouldReload(deps.storage, deps.now())) return
      leaving = true
      keep?.()
      deps.reload()
    })
  })
}

/** Test seam: a page that was "reloaded" in a test is a new one. */
export function resetChunkReload(): void {
  leaving = false
}
