import type { Page } from '@playwright/test'

// What the takeover gate watches in the browser (docs/plans/public-pages.md, "Takeover gate"):
// the observer that is installed before any page script, and the readings taken before and after
// the client takes the page over.

export interface Seen {
  emptyRoot: number
  loadingCard: number
  h1Values: string[]
  shifts: number
  shiftSources: string[]
  violations: string[]
}

export interface Shift {
  value: number
  start: number
  /** Chromium's `lastInputTime`: when the latest input was; a viewport resize counts as input. */
  lastInput: number
  /** Chromium's `hadRecentInput`: that input was less than 500 ms before the shift. */
  recentInput: boolean
  source: string
}

/** What the observer keeps in the page; `seen` sums the shifts from it. */
interface Recorded extends Omit<Seen, 'shifts' | 'shiftSources'> {
  entries: Shift[]
  /** Start and end of each screenshot (`capturing`), in `performance.now()` time. */
  captures: [number, number][]
}

/** Runs before any page script: records what the person could see go wrong. */
export function observe(): void {
  const seen: Recorded = { emptyRoot: 0, loadingCard: 0, h1Values: [], violations: [], entries: [], captures: [] }
  ;(window as unknown as { __seen: Recorded }).__seen = seen
  document.addEventListener('securitypolicyviolation', (e) => {
    seen.violations.push(`${e.violatedDirective} ${e.blockedURI}`)
  })
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        value: number
        startTime: number
        lastInputTime: number
        hadRecentInput: boolean
        sources?: { node: Element | null }[]
      }[]) {
        // Name what moved, so a failure says where to look.
        const names = (entry.sources ?? []).map((s) => {
          // A moved node can be a text node (no tagName, id or class), so read every part defensively.
          const n = s.node
          if (!n) return '?'
          const tag = (n.tagName ?? n.nodeName ?? '?').toLowerCase()
          return `${tag}${n.id ? `#${n.id}` : ''}.${String(n.getAttribute?.('class') ?? '').slice(0, 40)}`
        })
        seen.entries.push({
          value: entry.value,
          start: entry.startTime,
          lastInput: entry.lastInputTime,
          recentInput: entry.hadRecentInput,
          source: `${entry.value.toFixed(4)} ${names.join(' | ')}`,
        })
      }
    }).observe({ type: 'layout-shift', buffered: true })
  } catch {
    // layout-shift is Chromium only; the spec runs there
  }
  let painted = false
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      painted = true
    })
  })
  const look = () => {
    const root = document.getElementById('root')
    if (!root) return
    if (painted && root.firstElementChild === null) seen.emptyRoot++
    // The loading card is a paragraph under a card title (`common.loading`), never the whole root's
    // text, so look for any element whose own text is just that word. It counts at once, painted or not.
    const loading = [...root.querySelectorAll('*')].some(
      (el) =>
        [...el.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent ?? '')
          .join('')
          .trim() === 'Loading',
    )
    if (loading) seen.loadingCard++
    const h1 = root.querySelector('h1')?.textContent?.trim()
    if (h1 && seen.h1Values.at(-1) !== h1) seen.h1Values.push(h1)
  }
  new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true })
  document.addEventListener('DOMContentLoaded', look)
}

/**
 * A full-page screenshot resizes the view inside Chromium (`captureBeyondViewport`), and in the frame
 * after it Chromium can report a shift of something that never moved (#1614: the hero's flywheel, since removed,
 * "moving" 0.1072 from the page's corner to its place). The window kept here, with the resize's time
 * in `lastInputTime`, lets `seen` drop what the screenshot caused. It ends two animation frames after
 * the screenshot, so the frame that restores the view is inside it.
 */
export async function capturing<T>(page: Page, screenshot: () => Promise<T>): Promise<T> {
  const start = await page.evaluate(() => performance.now())
  try {
    return await screenshot()
  } finally {
    await page.evaluate(
      (from) =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              ;(window as unknown as { __seen?: Recorded }).__seen?.captures.push([from, performance.now()])
              resolve()
            })
          })
        }),
      start,
    )
  }
}

/** Every shift the observer got, and the screenshot windows. */
export async function recorded(page: Page): Promise<Pick<Recorded, 'entries' | 'captures'>> {
  return page.evaluate(() => (window as unknown as { __seen: Recorded }).__seen)
}

/**
 * The readings so far. A shift is left out only if a screenshot made it: it lies in that screenshot's
 * window and the latest input before it (the resize) does too. So a shift before the resize counts,
 * and so does one after the window, however soon. `hadRecentInput` is not looked at: nothing here
 * gives the page real input, and it depends on how fast the machine is.
 */
export async function seen(page: Page): Promise<Seen> {
  const { entries, captures, ...rest } = await page.evaluate(() => (window as unknown as { __seen: Recorded }).__seen)
  const fromScreenshot = (e: Shift) =>
    captures.some(([from, to]) => e.start >= from && e.start <= to && e.lastInput >= from && e.lastInput <= to)
  const counted = entries.filter((e) => !fromScreenshot(e))
  return { ...rest, shifts: counted.reduce((sum, e) => sum + e.value, 0), shiftSources: counted.map((e) => e.source) }
}

/** The boxes that must not move: the heading and, where there is one, the chart. */
export async function boxes(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      const r = el?.getBoundingClientRect()
      return r ? { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height } : null
    }
    return { h1: box(document.querySelector('#root h1')), chart: box(document.querySelector('#root [data-testid="profile"]')) }
  })
}

/** The colour the first stop of each zone gradient resolves to: the bars' zone colours. */
export async function zoneColours(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('#root svg linearGradient')].map((g) => {
      const stop = g.querySelector('stop')
      return stop ? getComputedStyle(stop).stopColor : ''
    }),
  )
}
