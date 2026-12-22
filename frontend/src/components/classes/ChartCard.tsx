import { useEffect, useState } from 'react'
import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import { GhostProfile } from '../jobs/GhostProfile'
import { ProfileChart } from './ProfileChart'

/** The wipe takes 0.6 s (motion-class.css); this ends the handoff if its end is never reported. */
export const HANDOFF_FALLBACK_MS = 1000

/**
 * The class profile on its card. It draws in from the left (`.chart-in`), or, when the instructor
 * watched the design finish (`arrive`), the placeholder's bars are wiped away where the chart is
 * wiped in (ADR 0013 section 2, amendment of 2026-12-22). `arrive` counts only when the card is
 * first shown; `onArrived` reports that it has been taken, so it plays once. The chart is there and
 * usable all along: the placeholder is a picture over its plot, and it is removed afterwards.
 */
export function ChartCard({
  segments,
  title,
  songs,
  arrive = false,
  onArrived,
}: {
  segments: DraftSegment[]
  title: string
  songs: Song[] | null
  arrive?: boolean
  onArrived?: (() => void) | undefined
}) {
  const [handoff] = useState(arrive)
  const [playing, setPlaying] = useState(arrive)

  useEffect(() => {
    if (handoff) onArrived?.()
  }, [handoff, onArrived])

  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      setPlaying(false)
    }, HANDOFF_FALLBACK_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [playing])

  return (
    <div
      // A handoff card never gets `chart-in`: adding it afterwards would draw the chart in again.
      className={`${handoff ? '' : 'chart-in '}relative overflow-hidden rounded-xl border border-line bg-surface p-3 pt-4 shadow-card`}
      data-arrival={playing || undefined}
      data-testid="chart-card"
    >
      <div aria-hidden="true" className="absolute inset-x-0 top-0 z-10 h-1 bg-heat" />
      <ProfileChart
        segments={segments}
        title={title}
        songs={songs}
        overlay={
          playing ? (
            <div
              aria-hidden="true"
              className="chart-ghost"
              data-testid="chart-ghost"
              onAnimationEnd={(event) => {
                if (event.target === event.currentTarget) setPlaying(false)
              }}
            >
              <GhostProfile className="h-full" />
            </div>
          ) : null
        }
      />
    </div>
  )
}
