import { useRef, useState } from 'react'
import { approveAndSave } from '../../api/approveAndSave'
import type { ClassSummary } from '../../api/classes'
import { OutcomeUnknownError, type Listener } from '../../api/deadline'
import { approveRefusal, startError } from '../../api/songMessages'
import type { Song, SongList } from '../../api/songs'
import { swapSong } from '../../api/swapSong'
import { useAction } from '../../components/forms'
import { t } from '../../i18n/t'
import type { Approval } from '../../lib/composer/approval_model'

/** What this page has asked of one list. `replaced` and `accepted` last: the server will take nothing more for it. */
export type Asked = 'swapping' | 'replaced' | 'approving' | 'accepted'

/**
 * What the composer workspace does to its song list: swap a song, approve the list, run a job start.
 * Everything is kept by list, so an answer that is late or never comes holds only the list it was asked
 * for. After every answer, a refusal and a lost one too, the class is read again (`changed`), and until
 * that has answered the page does not know what waits (`useClassData`'s `behind`).
 */
export function useListActions(
  classId: string,
  summary: ClassSummary,
  list: SongList | null,
  read: { reload: () => void; changed: () => void },
) {
  const [asked, setAsked] = useState<Record<string, Asked | undefined>>({})
  const [late, setLate] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, { doing: Asked; text: string } | undefined>>({})
  // The same as `asked`, known at once: a second press in the same frame must see it.
  const held = useRef(new Set<string>())
  const act = useAction()

  /** Asks the server one thing about a list; true when it took it. A list that is held is not asked for again. */
  const ask = async (listId: string, doing: 'swapping' | 'approving', done: Asked, task: (late: Listener) => Promise<unknown>, refusal: (error: unknown) => string) => {
    if (held.current.has(listId)) return false
    held.current.add(listId)
    setAsked((was) => ({ ...was, [listId]: doing }))
    setErrors((was) => ({ ...was, [listId]: undefined }))
    try {
      await task((isLate) => {
        setLate((was) => ({ ...was, [listId]: isLate }))
        // The answer may still come, but the class can say now what became of it.
        if (isLate) read.reload()
      })
      setAsked((was) => ({ ...was, [listId]: done }))
      return true
    } catch (error) {
      held.current.delete(listId)
      const text = error instanceof OutcomeUnknownError ? t('cw.step.lost') : refusal(error)
      setErrors((was) => ({ ...was, [listId]: { doing, text } }))
      setAsked((was) => ({ ...was, [listId]: undefined }))
      return false
    } finally {
      read.changed()
    }
  }
  const run = (task: () => Promise<unknown>) =>
    void act.run(task, startError).then((done) => {
      if (done !== undefined) read.reload()
    })
  const onSwap = (song: Song) => {
    if (list === null) return
    const { id, jobId } = list
    // When the server has made the swap it has cancelled that list's job: it is not approvable from here
    // on, however long the reads that show the new list take (#1521).
    void ask(id, 'swapping', 'replaced', (late) => swapSong({ classId, listRevisionId: id, listJobId: jobId ?? summary.songs.jobId ?? id, slot: song.position - 1, late }), startError)
  }
  const onApprove = ({ jobId, listId, contentHash }: Approval): Promise<boolean> =>
    ask(listId, 'approving', 'accepted', (late) => approveAndSave(jobId, listId, contentHash, late), (error) => approveRefusal(error).text)

  const now = list === null ? undefined : asked[list.id]
  const error = list === null ? undefined : errors[list.id]
  return {
    act,
    run,
    onSwap,
    onApprove,
    /** What this page has asked of the list it shows, and whether the answer is late. */
    asked: now ?? null,
    late: list !== null && late[list.id] === true,
    approveError: error?.doing === 'approving' ? error.text : null,
    swapError: error?.doing === 'swapping' ? error.text : null,
    clearApprove: () => {
      setErrors({})
    },
  }
}
