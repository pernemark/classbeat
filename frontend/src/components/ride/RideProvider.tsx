import { useCallback, useMemo, useRef, type ReactNode } from 'react'
import { isRunningDraft, type DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import { placeAt } from '../../lib/ride/place_calc'
import { RideGhostContext, RidePartContext, RideSeekContext, RideSongLineContext, RideStateContext } from './rideContext'
import { reducedMotion } from './reducedMotion'
import { RideSeek } from './RideSeek'
import { useRide } from './useRide'

/**
 * The one place of the ride for everything inside: the light and the ride (`RideStage`), the chart's
 * plot and the list of parts.
 */
export function RideProvider({
  segments,
  songs,
  songsComing = null,
  title,
  version,
  ghost = null,
  children,
}: {
  segments: DraftSegment[]
  /** The songs of the version shown, or null. */
  songs: readonly Song[] | null
  /** They are being found: gets the line of the light that is free meanwhile. */
  songsComing?: ((line: HTMLElement | null) => void) | null
  title: string
  /** The version shown: another one stops the rehearsal. */
  version: string
  /** The class before the last change, dotted behind the ride for a while. */
  ghost?: readonly DraftSegment[] | null
  children: ReactNode
}) {
  const { ride, at, from, take, toggle, stop } = useRide(segments, songs, version)
  const stage = useRef<HTMLDivElement>(null)
  const part = placeAt(ride, at)?.part ?? -1
  const goTo = useCallback(
    (index: number) => {
      const start = ride.partStarts[index]
      if (start === undefined) return
      take(start)
      // The call's own `behavior` would win over the reduced-motion rule of the style sheet.
      stage.current?.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
    },
    [ride, take],
  )
  const parts = useMemo(() => ({ part, goTo }), [part, goTo])
  const seek = useMemo(() => <RideSeek title={title} />, [title])
  const state = { ride, running: isRunningDraft(segments), at, from, take, toggle, stop, stage }
  return (
    <RideStateContext value={state}>
      <RidePartContext value={parts}>
        <RideGhostContext value={ghost}>
          <RideSeekContext value={ride.total > 0 ? seek : null}><RideSongLineContext value={songsComing}>{children}</RideSongLineContext></RideSeekContext>
        </RideGhostContext>
      </RidePartContext>
    </RideStateContext>
  )
}
