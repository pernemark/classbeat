import type { DraftSegment } from '../../api/draftTypes'
import type { Song, SongList } from '../../api/songs'

// Which class the composer's column shows (pure): a waiting list's own designed class, since that is
// what the approval covers, else the version being viewed.

export interface ShownClass {
  /** The waiting list whose designed class is shown and can be approved; null otherwise. */
  waiting: SongList | null
  segments: readonly DraftSegment[] | null
  title: string
  /** What is shown, by id: another one stops a rehearsal. */
  version: string
  /** The songs that belong to what is shown, for the light above the ride. */
  rideSongs: readonly Song[] | null
}

export function shownClass({
  ready,
  list,
  revision,
  classTitle,
  viewingId,
  currentId,
}: {
  /** The class's chip says it is ready to approve. */
  ready: boolean
  list: SongList | null
  /** The viewed version, once it is read. */
  revision: { name: string; segments: readonly DraftSegment[] } | null
  classTitle: string
  viewingId: string | null
  currentId: string | null
}): ShownClass {
  const waiting = ready && list !== null && list.status === 'waiting' ? list : null
  const preview = waiting?.preview ?? null
  return {
    waiting,
    segments: preview?.segments ?? revision?.segments ?? null,
    title: preview?.name ?? revision?.name ?? classTitle,
    version: waiting?.id ?? viewingId ?? '',
    // A list's designed class goes with its own songs, whatever version is being viewed.
    rideSongs: preview !== null || viewingId === currentId ? (list?.songs ?? null) : null,
  }
}
