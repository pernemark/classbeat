import { Flame, Gamepad2, Zap } from 'lucide-react'
import { useT } from '../../i18n/I18n'
import { gameMarkerName } from '../../lib/games'
import { zoneName, type Bar } from '../../lib/profile'
import { LEVEL_CLASSES, MARKER_PX, markerLevels } from '../../lib/rideLabels'
import { MARK_ROOM } from './plotHeight_calc'
import { clock } from '../../lib/workout'

const isMarked = (bar: Bar) => bar.zone >= 6 || bar.game !== undefined

/**
 * The flame, bolt and game markers over the bars. Where the bars are too close for all of them at a
 * width, games are kept first, then bolts, then flames (lib/rideLabels); `MarkerList` names them all.
 */
export function MarkerList({ bars }: { bars: readonly Bar[] }) {
  const t = useT()
  const marked = bars.filter(isMarked)
  if (marked.length === 0) return null
  return (
    <ul className="sr-only" data-testid="marker-list">
      {marked.map((bar) => (
        <li key={bar.start}>
          {[
            bar.game === undefined ? null : gameMarkerName(bar.game, bar.sec),
            t('class.chart.zoneName', { zone: bar.zone, name: zoneName(bar.zone) }),
            t('class.chart.range', { from: clock(bar.start), to: clock(bar.start + bar.sec) }),
          ]
            .filter((part) => part !== null)
            .join(', ')}
        </li>
      ))}
    </ul>
  )
}

export function ChartMarkers({ bars, total, top }: { bars: readonly Bar[]; total: number; top: (bar: Bar) => number }) {
  const marked = bars.filter(isMarked)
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
