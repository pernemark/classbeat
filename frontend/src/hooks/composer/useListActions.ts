import { useEffect, useRef, useState } from 'react'
import { approveAndSave } from '../../api/approveAndSave'
import type { ClassSummary } from '../../api/classes'
import { ApiError } from '../../api/client'
import { OutcomeUnknownError, type Listener } from '../../api/deadline'
import { fillSongs } from '../../api/fillSongs'
import { resumePlaylist } from '../../api/resumePlaylist'
import { approveRefusal, isClassBusy, startError } from '../../api/songMessages'
import type { Song, SongList } from '../../api/songs'
import { swapSong } from '../../api/swapSong'
import { t } from '../../i18n/t'
import type { Approval } from '../../lib/composer/approval_model'
import { useStart } from '../useStart'

/** A swap is refused while the plan does not cover the composer (#1683): the page may have read that before it was so. */
const swapError = (error: unknown) => (error instanceof ApiError && error.reason === 'soundless_not_evaluated' ? t('cw.uncovered') : startError(error))

/** What this page has asked of one list. `replaced` and `accepted` last: the server will take nothing more for it. */
export type Asked = 'swapping' | 'replaced' | 'approving' | 'accepted'

/**
 * What the composer workspace does to its song list: swap a song, approve the list, and
 * once it ended with nothing to show, find songs or create the playlist again (`again`).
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
  const again = useStart()
  const reread = useRef(read.reload)
  useEffect(() => {
    reread.current = read.reload
  })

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

  // The class says what became of a start that is not answered, or that an earlier press made.
  const { unknown, pending, other, drop } = again
  useEffect(() => {
    if (unknown || other) reread.current()
  }, [unknown, pending, other])
  const openJob = summary.openJob?.id ?? null
  /** The job that was open at the press: another one since is the answer. */
  const before = useRef<string | null>(null)
  useEffect(() => {
    if (unknown && openJob !== null && openJob !== before.current) drop()
  }, [unknown, openJob, drop])

  const startAgain = (scope: string, button: string, task: (key: string, late: Listener) => Promise<string>) => {
    before.current = openJob
    void again.start({
      scope,
      button,
      unknown: 'cw.lost.again',
      task,
      done: () => {
        read.reload()
      },
      describe: (error, doubt) => {
        if (!doubt || !isClassBusy(error)) return startError(error)
        read.reload() // the earlier press did start it, and it still runs
        return null
      },
    })
  }
  const onFindAgain = () => {
    const sketchRevisionId = summary.currentRevisionId
    // No key goes along: the server refuses a second one while the first is at work (`api/fillSongs.ts`).
    if (sketchRevisionId !== null) startAgain(`find.${sketchRevisionId}`, t('cw.findAgain'), (_key, late) => fillSongs({ classId, sketchRevisionId, retry: true }, late))
  }
  const onCreateAgain = () => {
    const jobId = list?.jobId ?? summary.songs.jobId
    if (jobId !== null) startAgain(`resume.${jobId}`, t('cw.createAgain'), (key, late) => resumePlaylist(classId, key, late))
  }
  const onSwap = (song: Song) => {
    if (list === null) return
    const { id, jobId } = list
    // When the server has made the swap it has cancelled that list's job: it is not approvable from here
    // on, however long the reads that show the new list take (#1521).
    void ask(id, 'swapping', 'replaced', (late) => swapSong({ classId, listRevisionId: id, listJobId: jobId ?? summary.songs.jobId ?? id, slot: song.position - 1, late }), swapError)
  }
  const onApprove = ({ jobId, listId, contentHash }: Approval): Promise<boolean> =>
    ask(listId, 'approving', 'accepted', (late) => approveAndSave(jobId, listId, contentHash, late), (error) => approveRefusal(error).text)

  const now = list === null ? undefined : asked[list.id]
  const error = list === null ? undefined : errors[list.id]
  return {
    again,
    onFindAgain,
    onCreateAgain,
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
