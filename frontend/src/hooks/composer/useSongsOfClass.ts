import type { ClassSongs } from '../../api/classSongs'
import { getSongList, type SongList } from '../../api/songs'
import { useRead, type Read } from '../useRead'

/**
 * The class's newest song list while it waits for approval or is approved (ADR 0038 section 5):
 * the songs for the segment list, and for a waiting list its designed class (`preview`) and the
 * ids the approval names. A new list (a swap or a change stores one) is read again by its
 * revision id; a list that is no longer shown reads as none. The page approves from it, so a read
 * that brings nothing is shown with a retry (`failure`).
 */
export function useSongsOfClass(classId: string, songs: ClassSongs): { list: SongList | null; read: Read<SongList> } {
  const revisionId = (songs.state === 'waiting' || songs.state === 'approved') && songs.revisionId !== null ? songs.revisionId : null
  const read = useRead(
    (signal) => getSongList(classId, revisionId ?? '', signal),
    `${classId}/${revisionId ?? ''}`,
    revisionId !== null,
  )
  return { list: revisionId !== null && read.data?.id === revisionId ? read.data : null, read }
}
