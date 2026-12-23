import { useState } from 'react'
import { approveAndSave } from '../../api/approveAndSave'
import type { ClassSummary } from '../../api/classes'
import { approveRefusal, startError } from '../../api/songMessages'
import type { Song } from '../../api/songs'
import { swapSong } from '../../api/swapSong'
import { useAction } from '../../components/forms'
import type { useSongsOfClass } from './useSongsOfClass'

/** What the composer workspace does to its song list: swap a song, approve the list, run a job start. */
export function useListActions(classId: string, summary: ClassSummary, list: ReturnType<typeof useSongsOfClass>, reload: () => void) {
  // The song list a successful swap replaced; it stays on screen until the reads bring the new one.
  const [replaced, setReplaced] = useState<string | null>(null)
  const act = useAction()
  const approve = useAction()

  const run = (task: () => Promise<unknown>) =>
    void act.run(task, startError).then((done) => {
      if (done !== undefined) reload()
    })
  const onSwap = (song: Song) => {
    if (list === null) return
    const replacing = list.id
    run(async () => {
      const job = await swapSong({
        classId,
        listRevisionId: replacing,
        listJobId: list.jobId ?? summary.songs.jobId ?? list.id,
        slot: song.position - 1,
      })
      // The server cancelled that list's job when it made the swap: it is not approvable from here on,
      // however long the reads that show the new list take (#1521).
      setReplaced(replacing)
      return job
    })
  }
  const onApprove = () => {
    if (list === null || list.id === replaced) return
    const jobId = list.jobId ?? summary.songs.jobId
    if (jobId === null) return
    void approve.run(() => approveAndSave(jobId, list.id, list.contentHash), (e) => approveRefusal(e).text).then((done) => {
      if (done !== undefined) reload()
    })
  }
  return { replaced, act, approve, run, onSwap, onApprove }
}
