import type { DraftSegment } from '../../api/draftTypes'
import { flatten, heightShare } from '../../lib/profile'
import { rideShape } from '../../lib/rideShape'
import { GHOST_HEIGHTS, levelAt } from '../../lib/rideLevel_calc'
import type { ReadySongs } from '../../lib/songMarks_calc'
import { isFaintZone, zoneFill } from '../classes/zoneClasses'
import { GhostProfile } from '../jobs/GhostProfile'
import { RideDrawing } from './RideDrawing'
import { SongMarks } from './SongMarks'

/**
 * The ride as the picture of the work (#1665): rough and dashed while there is no version, solid once
 * there is one, and on it a mark for each song that is ready.
 */
export function WorkRide({ segments, songs }: { segments: readonly DraftSegment[] | null; songs: ReadySongs | null }) {
  const bars = segments === null ? [] : flatten(segments as DraftSegment[])
  const steps = bars.map((bar) => ({ length: bar.sec, level: heightShare(bar.zone) }))
  const shape = rideShape(steps, { width: 1000, base: 112, rise: 106, slant: 3 })
  const solid = shape.bars.length > 0
  // The height in percent of the drawing's box, from the same numbers each shape is drawn with.
  const heightAt = (percent: number) =>
    solid
      ? levelAt(steps, percent / 100) * (106 / 112) * 100
      : levelAt(GHOST_HEIGHTS.map((h) => ({ length: 1, level: h / 80 })), percent / 100) * 100
  return (
    // Room above for a mark on the highest part.
    <div className="pt-4" data-testid="work-ride">
      <div className="relative">
        {solid ? (
          <svg aria-hidden="true" viewBox="0 0 1000 112" preserveAspectRatio="none" className="@container block h-28 w-full">
            <RideDrawing shape={shape} fill={(i) => zoneFill(bars[i]!.zone)} faint={(i) => isFaintZone(bars[i]!.zone)} />
          </svg>
        ) : (
          <GhostProfile />
        )}
        {songs !== null && songs.of !== null ? <SongMarks positions={songs.positions} of={songs.of} heightAt={heightAt} /> : null}
      </div>
    </div>
  )
}
