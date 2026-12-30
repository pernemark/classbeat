import type { ClassSummary } from '../api/classes'

// Which running jobs of a composer class are drawn as a ride by their status (#1665). Pure. While
// this is true the class page shows that one ride and not the chart under it as well.

/**
 * Whether the class's song job works on an approved list (phase 2: the playlist and the class), and does not
 * look for songs. The newest stored list can be an approved one of an older sketch while a new sketch gets
 * its songs: that search is the fill of the current sketch, still unfinished (`failure` is null), and is not the job of
 * that list. Creating the playlist again is another job as well, but its sketch's fill has ended.
 */
export function inPhaseTwo({ currentRevisionId, openJob, songs, composer }: Pick<ClassSummary, 'currentRevisionId' | 'openJob' | 'songs' | 'composer'>): boolean {
  const { fill } = composer
  const searching =
    openJob?.kind === 'design_with_songs' &&
    openJob.id !== songs.jobId &&
    fill !== null &&
    fill.sketchRevisionId === currentRevisionId &&
    fill.failure === null
  return songs.state === 'approved' && !searching
}

const SONG_KINDS: readonly string[] = ['design_with_songs', 'revise_songs']

export type RideJob = 'sketch' | 'songs' | null

export function rideJob(kind: string, phaseTwo: boolean, currentOrigin: string | null): RideJob {
  if (SONG_KINDS.includes(kind)) return phaseTwo ? null : 'songs'
  // The first sketch has no version yet; a change of a sketch keeps the chart it changes.
  if (kind === 'design_draft' && currentOrigin === null) return 'sketch'
  return null
}
