import { useContext, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Song } from '../../api/songs'
import { useT } from '../../i18n/I18n'
import { cadenceText, flatten, heightShare, inclineText, zoneCount, zoneName, type Bar } from '../../lib/profile'
import { gameLabel } from '../../lib/games'
import { clock, totalSeconds } from '../../lib/workout'
import { isRunningDraft, type DraftSegment } from '../../api/draftTypes'
import { rideShape } from '../../lib/rideShape'
import { RideDrawing } from '../ride/RideDrawing'
import { RideGhostContext, RideSeekContext } from '../ride/rideContext'
import { TimeAxis, ZoneColumn, ZoneLines } from './ChartGrid'
import { ChartMarkers, MarkerList } from './ChartMarkers'
import { RIDE_PX, TALL_RIDE_PX, chartShape } from './plotHeight_calc'
import { SongStrip } from './SongStrip'
import { isFaintZone, zoneFill } from './zoneClasses'

// The class profile (ADR 0013 section 7, redrawn by #1658): x is time, bar height and colour are the
// zone, the ride stands on the page's ground with an ink outline along its top, a flame sits above
// zone 6 and a bolt above zone 7. A zone is never told by colour alone: height, the markers, the Z
// labels, the detail bar and the "Song by song" list under it all carry it. The chart is in CSS
// pixels and its x in percent, so it needs no measuring and its text is never scaled down.
//
// Inside a `RideProvider` (the class pages, ADR 0043 section 4) the ride's place drives it: the
// plot gets the place's slider, and the detail bar gives way to the light above the ride.

/** The plot's own width in drawing units, and half a shoulder's run in them. */
const UNITS = 1000
const SHOULDER = 3

export function ProfileChart({
  segments,
  title,
  songs,
  overlay = null,
  tall = false,
}: {
  segments: DraftSegment[]
  title: string
  songs: Song[] | null
  /** A picture laid over the plot, and only the plot (the arriving placeholder of `ChartCard`). */
  overlay?: ReactNode
  /** The class pages: a taller plot than every other chart. */
  tall?: boolean
}) {
  const t = useT()
  const bars = flatten(segments)
  // A running class (intervals with an incline and no cadence): five zones, an incline instead of
  // cadence and position, and no flame or bolt (those mark the bike-only zones 6 and 7).
  const running = isRunningDraft(segments)
  const zones = Array.from({ length: zoneCount(running) }, (_, i) => i + 1)
  const total = totalSeconds(segments)
  const [selected, setSelected] = useState<number | null>(null)
  const seek = useContext(RideSeekContext)
  const before = useContext(RideGhostContext)
  const driven = seek !== null
  if (total <= 0) return null
  const geometry = chartShape(bars, zones.length, tall ? TALL_RIDE_PX : RIDE_PX)
  const { plotH, axisY } = geometry
  const H = axisY + 28
  const top = (bar: Bar) => axisY - plotH * heightShare(bar.zone)
  // On the same time scale as the class now; what was longer ends at the plot's edge.
  const box = { width: UNITS, total, base: axisY, rise: plotH, slant: SHOULDER }
  const shapeOf = (of: readonly Bar[]) => rideShape(of.map((bar) => ({ length: bar.sec, level: heightShare(bar.zone) })), box)
  const shape = shapeOf(bars)
  const ghost = before === null ? undefined : shapeOf(flatten(before as DraftSegment[])).outline
  const hardest = Math.max(...bars.map((b) => b.zone))
  const summary = t(running ? 'class.chart.summaryRunning' : 'class.chart.summary', {
    title,
    segments: segments.length,
    total: clock(total),
    zone: hardest,
  })
  const move = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const last = bars.length - 1
    let next: number | null
    if (event.key === 'ArrowRight') next = selected === null ? 0 : Math.min(selected + 1, last)
    else if (event.key === 'ArrowLeft') next = selected === null ? 0 : Math.max(selected - 1, 0)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    else if (event.key === 'Escape') next = null
    else return
    event.preventDefault()
    setSelected(next)
  }
  const chosen: Bar | undefined = selected === null ? undefined : bars[selected]
  return (
    <figure className="m-0 flex flex-col gap-3">
      <div
        {...(driven ? {} : { tabIndex: 0, role: 'group', 'aria-label': t('class.chart.keys', { title }), onKeyDown: move })}
        className={`rounded-lg bg-ride-ground px-2 ${driven ? 'py-0 sm:py-3' : 'py-3'} text-ride-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus`}
        data-testid="profile"
      >
        <div className="flex">
          <ZoneColumn zones={zones} shape={geometry} height={H} />
          <div className="@container relative min-w-0 flex-1">
            <svg className="profile-plot block w-full" height={H} role="img" aria-label={summary}>
              <ZoneLines zones={zones} shape={geometry} />
              <svg viewBox={`0 0 ${String(UNITS)} ${String(H)}`} preserveAspectRatio="none" width="100%" height={H} overflow="visible">
                <RideDrawing
                  shape={shape}
                  line={3}
                  ghost={ghost}
                  faint={(i) => isFaintZone(bars[i]?.zone ?? 1)}
                  fill={(i) => `${zoneFill(bars[i]?.zone ?? 1)} ${selected === i ? 'stroke-ride-ink' : ''}`}
                  barProps={(i) => ({
                    'data-bar': i,
                    'data-zone': bars[i]?.zone,
                    strokeWidth: 3,
                    vectorEffect: 'non-scaling-stroke',
                    onMouseEnter: () => {
                      setSelected(i)
                    },
                    onClick: () => {
                      setSelected(i)
                    },
                  })}
                />
              </svg>
              <ChartMarkers bars={bars} total={total} top={top} />
              <TimeAxis total={total} axisY={axisY} />
              {chosen === undefined ? null : (
                // A dot under the chosen bar: the choice is told by a shape, not by colour alone.
                <circle
                  data-testid="profile-chosen"
                  cx={`${String(((chosen.start + chosen.sec / 2) / total) * 100)}%`}
                  cy={axisY + 7}
                  r="5"
                  className="fill-ride-ink"
                />
              )}
            </svg>
            {seek}
            {overlay}
          </div>
        </div>
        <MarkerList bars={bars} />
        {songs !== null && songs.length > 0 ? (
          <div className="pl-5">
            <SongStrip songs={songs} total={total} left={0} />
          </div>
        ) : null}
      </div>
      {driven ? null : (
        <figcaption className="m-0 rounded-md bg-raised px-3 py-2 text-[0.9375rem] text-text" data-testid="profile-detail" aria-live="polite">
          {chosen === undefined ? (
            <span className="text-muted">
              {t('class.chart.select')}
            </span>
          ) : (
            <>
              <strong>
                {t('class.chart.zoneName', { zone: chosen.zone, name: zoneName(chosen.zone) })}
              </strong>
              {', '}
              {t('class.chart.range', { from: clock(chosen.start), to: clock(chosen.start + chosen.sec) })}
              {', '}
              {running ? (
                inclineText(chosen.gradient).toLowerCase()
              ) : (
                <>
                  {cadenceText(chosen.rpm)}
                  {', '}
                  {chosen.standing ? t('class.position.standingLower') : t('class.position.seatedLower')}
                </>
              )}
              {chosen.game !== undefined ? <>{', '}{gameLabel(chosen.game)}</> : null}
              {chosen.cue ? <>{': '}{chosen.cue}</> : null}
            </>
          )}
        </figcaption>
      )}
    </figure>
  )
}
