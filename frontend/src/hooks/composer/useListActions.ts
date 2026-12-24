import { useRef, useState } from 'react'
import { approveAndSave } from '../../api/approveAndSave'
import type { ClassSummary } from '../../api/classes'
import { approveRefusal, startError } from '../../api/songMessages'
import type { Song, SongList } from '../../api/songs'
import { swapSong } from '../../api/swapSong'
import { useAction } from '../../components/forms'
import type { Approval } from '../../lib/composer/approval_model'

/** A list the server took a change of, and the class as the page held it then. */
interface Settled {
  listId: string
  before: ClassSummary
}

/** What the composer workspace does to its song list: swap a song, approve the list, run a job start. */
export function useListActions(classId: string, summary: ClassSummary, list: SongList | null, reload: () => void) {
  // The song list a successful swap replaced; it stays on screen until the reads bring the new one.
  const [replaced, setReplaced] = useState<Settled | null>(null)
  // The one an approval was accepted for: it still shows as waiting until the reads bring the running job.
  const [approved, setApproved] = useState<Settled | null>(null)
  const sending = useRef(false)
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
      setReplaced({ listId: replacing, before: summary })
      return job
    })
  }
  /** Sends exactly this approval, once; true when the server took it. A second press while it is open sends nothing. */
  const onApprove = async (approval: Approval): Promise<boolean> => {
    if (sending.current || approval.listId === replaced?.listId || approval.listId === approved?.listId) return false
    sending.current = true
    const job = await approve.run(
      () => approveAndSave(approval.jobId, approval.listId, approval.contentHash),
      (e) => approveRefusal(e).text,
    )
    sending.current = false
    if (job === undefined) return false
    setApproved({ listId: approval.listId, before: summary })
    reload()
    return true
  }
  const shows = (settled: Settled | null) => settled !== null && list?.id === settled.listId
  return {
    act,
    run,
    onSwap,
    onApprove,
    replaced: shows(replaced),
    approving: approve.busy,
    accepted: shows(approved),
    /** The class was read after that change and still shows the old list: only another read can bring the new one. */
    readSince: (shows(replaced) && replaced?.before !== summary) || (shows(approved) && approved?.before !== summary),
    approveError: approve.error,
    clearApprove: approve.clear,
  }
}
