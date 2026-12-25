import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import { GhostProfile } from '../jobs/GhostProfile'
import { ProfileChart } from './ProfileChart'
import { useArrival } from './use-arrival'

/**
 * The class profile on its card. It draws in from the left (`.chart-in`), or, when the instructor
 * watched the design finish (`arrive`), the placeholder's bars are wiped away where the chart is
 * wiped in, once the card is on screen (ADR 0013 section 2, amendment of 2026-12-22). `arrive`
 * counts only when the card is first shown; `onArrived` reports that it has been taken, so it plays
 * once. The chart is there and usable all along: the placeholder is a picture over its plot, and
 * using the chart removes it at once.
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
  const box = useRef<HTMLDivElement>(null)
  const { arrival, finish } = useArrival(arrive, box)
  // A finger that starts a scroll on the chart is not a use of it; a tap ends in a click.
  const pointed = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') finish()
  }

  useEffect(() => {
    if (handoff) onArrived?.()
  }, [handoff, onArrived])

  return (
    <div
      ref={box}
      // A handoff card never gets `chart-in`: adding it afterwards would draw the chart in again.
      className={`${handoff ? '' : 'chart-in '}relative overflow-hidden rounded-xl border border-line bg-surface p-3 pt-4 shadow-card`}
      data-arrival={arrival ?? undefined}
      data-testid="chart-card"
      onFocus={finish}
      onClick={finish}
      onPointerDown={pointed}
      onPointerMove={pointed}
    >
      <div aria-hidden="true" className="absolute inset-x-0 top-0 z-10 h-1 bg-mark" />
      <ProfileChart
        segments={segments}
        title={title}
        songs={songs}
        tall
        overlay={
          arrival === null ? null : (
            <div
              aria-hidden="true"
              className="chart-ghost"
              data-testid="chart-ghost"
              onAnimationEnd={(event) => {
                if (event.target === event.currentTarget) finish()
              }}
            >
              <GhostProfile onStage />
            </div>
          )
        }
      />
    </div>
  )
}
