import { Flame, Gamepad2, Zap } from 'lucide-react'
import { gameMarkerName } from '../../lib/games'
import type { Bar } from '../../lib/profile'
import { LEVEL_CLASSES, MARKER_PX, markerLevels } from '../../lib/rideLabels'
import { MARK_ROOM } from './plotHeight_calc'

/**
 * The flame, bolt and game markers over the bars. Where the bars are too close for all of them at a
 * width, games are kept first, then bolts, then flames (lib/rideLabels).
 */
export function ChartMarkers({ bars, total, top }: { bars: readonly Bar[]; total: number; top: (bar: Bar) => number }) {
  const marked = bars.filter((bar) => bar.zone >= 6 || bar.game !== undefined)
  const share = (bar: Bar) => (bar.start + bar.sec / 2) / total
  const levels = markerLevels(marked.map((bar) => ({ share: share(bar), rank: bar.game !== undefined ? 0 : bar.zone === 7 ? 1 : 2 })))
  const size = { x: -MARKER_PX / 2, width: MARKER_PX, height: MARKER_PX, className: 'stroke-ride-ink' }
  return marked.map((bar, i) => {
    const level = levels[i]
    if (level === null || level === undefined) return null
    const y = top(bar) - MARK_ROOM - 2
    return (
      <svg key={bar.start} x={`${String(share(bar) * 100)}%`} overflow="visible" className={LEVEL_CLASSES[level]}>
        {bar.zone === 6 ? <Flame data-testid="marker-flame" aria-hidden="true" y={y} {...size} /> : null}
        {bar.zone === 7 ? <Zap data-testid="marker-bolt" aria-hidden="true" y={y} {...size} /> : null}
        {bar.game !== undefined ? (
          <Gamepad2
            data-testid="marker-game"
            data-game={bar.game}
            role="img"
            aria-label={gameMarkerName(bar.game, bar.sec)}
            y={y - (bar.zone >= 6 ? MARK_ROOM : 0)}
            {...size}
          />
        ) : null}
      </svg>
    )
  })
}
