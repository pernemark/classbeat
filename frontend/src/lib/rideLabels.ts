// Which minute labels and markers of the class chart show at which width, so that none touch
// (#1658). Pure, and told by container width alone: the public pages are rendered without a window.

/** The narrowest plot (a 320 px screen) and the widths, in px, at which more may show. */
export const LEVEL_WIDTHS = [210, 352, 544, 832] as const

/** The classes that show a thing from a level on; the widths are those above, in rem. */
export const LEVEL_CLASSES = ['', 'hidden @min-[22rem]:inline', 'hidden @min-[34rem]:inline', 'hidden @min-[52rem]:inline'] as const

/** Room for one label ("45 min" at 11 px) and for one marker. */
const LABEL_PX = 40
export const MARKER_PX = 14

/** Each step divides the next, so that a label that shows on a narrow plot also shows on a wide one. */
const STEPS_MIN = [5, 10, 20, 40, 80]

export interface Tick {
  minutes: number
  /** Its place as a share of the class. */
  share: number
  level: number
}

export function minuteTicks(totalSec: number): Tick[] {
  const totalMin = totalSec / 60
  const ticks: Tick[] = []
  for (let minutes = 5; minutes < totalMin; minutes += 5) {
    const share = minutes / totalMin
    const level = LEVEL_WIDTHS.findIndex((width) => {
      const step = STEPS_MIN.find((s) => (s / totalMin) * width >= LABEL_PX) ?? 80
      // Half a label must fit between the tick and the end of the plot.
      return minutes % step === 0 && (1 - share) * width >= LABEL_PX / 2
    })
    if (level >= 0) ticks.push({ minutes, share, level })
  }
  return ticks
}

/**
 * The level from which each marker's column shows; null when it never fits. `items` are places as
 * shares of the class; a lower `rank` is placed first.
 */
export function markerLevels(items: readonly { share: number; rank: number }[]): (number | null)[] {
  const levels: (number | null)[] = items.map(() => null)
  const order = items.map((item, i) => ({ ...item, i })).sort((a, b) => a.rank - b.rank || a.share - b.share)
  const placed: number[] = []
  LEVEL_WIDTHS.forEach((width, level) => {
    for (const item of order) {
      if (levels[item.i] !== null || placed.some((share) => Math.abs(share - item.share) * width < MARKER_PX)) continue
      levels[item.i] = level
      placed.push(item.share)
    }
  })
  return levels
}
