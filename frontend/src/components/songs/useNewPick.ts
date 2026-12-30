import { ApiError } from '../../api/client'
import type { Listener } from '../../api/deadline'
import { cancelJob, type Job } from '../../api/jobs'
import { startError } from '../../api/songMessages'
import { createPickJob, type PickInput, type SongList } from '../../api/songs'
import { useStart } from '../../hooks/useStart'
import { t as translate } from '../../i18n/t'
import { classContext, currentConnectionIds, followUpBrief, isNotConnected, startAfterCancel } from '../../lib/songs'
import { recallPick, rememberPick } from '../../lib/submittedInput'
import { useRouter } from '../../router/Router'

/**
 * Starts a new pick for the class of `job` after stopping the waiting one (ADR 0008 section 5):
 * the two calls are sequential, and a `class_busy` answer to the second waits for the first.
 * Stopping is harmless to repeat (`jobs/user.py cancel`), so a press after a lost answer does both again.
 */
export function useNewPick(job: Job, list: SongList, onStarted?: () => void) {
  const { navigate } = useRouter()
  const action = useStart()

  const stopAndRead = async (replace: number[] | null, note: string, listener: Listener): Promise<PickInput> => {
    try {
      await cancelJob(job.id, listener)
    } catch (error) {
      // 409: the job ended on its own (expired, say), which a new pick accepts as well.
      if (!(error instanceof ApiError && error.status === 409)) throw error
    }
    // The waiting job is already stopped here, so a failed read must say so and not look like nothing happened.
    const ids = await currentConnectionIds().catch((error: unknown) => {
      throw isNotConnected(error) ? error : new StoppedError()
    })
    // The class's own brief; this tab's remembered form only when the class has none.
    const context = await classContext(job.classId).catch(() => {
      throw new StoppedError()
    })
    const kept = recallPick(job.id)
    return {
      class_id: job.classId,
      brief: followUpBrief(context.brief ?? kept?.brief ?? null, list.targetSec, note),
      mode: 'pick',
      ...(replace !== null && replace.length > 0 ? { seed: { song_list_revision_id: list.id, replace } } : {}),
      mowl_connection_id: ids.mowl,
      spotify_connection_id: ids.spotify,
    }
  }

  /** `button`: the words on the button that was pressed. */
  const start = (replace: number[] | null, note: string, button: string) => {
    void action.start({
      scope: `pick.${job.id}`,
      button,
      about: JSON.stringify([replace, note]),
      unknown: 'unknown.start.newPick',
      prepare: (listener) => stopAndRead(replace, note, listener),
      task: async (key, listener, input, turn) => ({
        input,
        created: await startAfterCancel(() => createPickJob(input, key, listener), turn),
      }),
      unsent: 'songs.approval.stopped',
      done: ({ input, created }) => {
        rememberPick(created.id, input)
        // In the class workspace the new pick shows up on the class itself.
        if (onStarted) onStarted()
        else navigate(`/jobs/${created.id}`)
      },
      describe: (error, doubt) =>
        doubt && error instanceof StoppedError ? translate('unknown.start.newPick', { button }) : describeStart(error),
    })
  }
  return { start, action }
}

/** The waiting songs were stopped, but the class could not be read for the new pick. */
class StoppedError extends Error {}

function describeStart(error: unknown): string {
  if (error instanceof StoppedError) return translate('songs.approval.stopped')
  if (isNotConnected(error)) return startError(new ApiError(409, 'not_connected', null, undefined))
  if (error instanceof ApiError && error.reason === 'invalid_input') {
    return translate('songs.approval.cannotChange')
  }
  return startError(error)
}
