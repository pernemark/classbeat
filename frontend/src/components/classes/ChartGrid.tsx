import { useT } from '../../i18n/I18n'
import { heightShare } from '../../lib/profile'
import { LEVEL_CLASSES, minuteTicks } from '../../lib/rideLabels'
import type { PlotShape } from './plotHeight_calc'

/** The zone numbers, in a column of their own beside the plot, level with the plot's zone lines. */
export function ZoneColumn({ zones, shape, height }: { zones: readonly number[]; shape: PlotShape; height: number }) {
  const t = useT()
  return (
    <svg aria-hidden="true" width="20" height={height} className="shrink-0">
      {zones.map((z) => (
        <text key={z} x="0" y={shape.axisY - shape.plotH * heightShare(z) + 4} fontSize={11} className="fill-ride-label">
          {t('class.zone.short', { zone: z })}
        </text>
      ))}
    </svg>
  )
}

export function ZoneLines({ zones, shape }: { zones: readonly number[]; shape: PlotShape }) {
  return zones.map((z) => {
    const y = shape.axisY - shape.plotH * heightShare(z)
    return <line key={z} x1="0" x2="100%" y1={y} y2={y} className="stroke-ride-grid" strokeWidth={1} />
  })
}

/** The time axis with as many minute labels as fit the width without touching. */
export function TimeAxis({ total, axisY }: { total: number; axisY: number }) {
  const t = useT()
  return (
    <>
      <line x1="0" x2="100%" y1={axisY} y2={axisY} className="stroke-ride-label" strokeWidth={1} />
      {minuteTicks(total).map((tick) => {
        const x = `${String(tick.share * 100)}%`
        return (
          <g key={tick.minutes} className={LEVEL_CLASSES[tick.level]}>
            <line x1={x} x2={x} y1={axisY} y2={axisY + 4} className="stroke-ride-label" />
            <text x={x} y={axisY + 22} fontSize={11} textAnchor="middle" className="fill-ride-label">
              {t('class.chart.minutes', { minutes: tick.minutes })}
            </text>
          </g>
        )
      })}
    </>
  )
}
