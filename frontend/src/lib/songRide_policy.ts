// Which running jobs of a composer class are drawn as a ride by their status (#1665). Pure. While
// this is true the class page shows that one ride and not the chart under it as well.

const SONG_KINDS: readonly string[] = ['design_with_songs', 'revise_songs']

export type RideJob = 'sketch' | 'songs' | null

export function rideJob(kind: string, songsApproved: boolean, currentOrigin: string | null): RideJob {
  if (SONG_KINDS.includes(kind)) return songsApproved ? null : 'songs'
  // The first sketch has no version yet; a change of a sketch keeps the chart it changes.
  if (kind === 'design_draft' && currentOrigin === null) return 'sketch'
  return null
}
