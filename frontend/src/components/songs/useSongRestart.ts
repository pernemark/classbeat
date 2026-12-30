import { ApiError } from '../../api/client'
import { getClass } from '../../api/classes'
import type { Job } from '../../api/jobs'
import { startError } from '../../api/songMessages'
import {
  createPickJob,
  createReviseSongsJob,
  getSongList,
  PICK_KIND,
  type PickInput,
  type ReviseSongsInput,
} from '../../api/songs'
import { useStart } from '../../hooks/useStart'
import { useT } from '../../i18n/I18n'
import { classContext, currentConnectionIds, followUpBrief, isNotConnected } from '../../lib/songs'
import { startAgainPath } from '../../lib/startRequest'
import { forgetInput, recallPick, rememberPick } from '../../lib/submittedInput'
import { useRouter } from '../../router/Router'

// The two ways on from a song job that ended without a class: the playlist once more, or other songs.

function describe(error: unknown): string {
  if (isNotConnected(error)) return startError(new ApiError(409, 'not_connected', null, undefined))
  return startError(error)
}

type ResumeInput = { pick: PickInput } | { change: ReviseSongsInput }

async function resumeInput(job: Job, revisionId: string): Promise<ResumeInput> {
  const ids = await currentConnectionIds()
  const list = await getSongList(job.classId, revisionId)
  const shared = {
    class_id: job.classId,
    mode: 'resume' as const,
    resume: { song_list_revision_id: revisionId },
    mowl_connection_id: ids.mowl,
    spotify_connection_id: ids.spotify,
  }
  if (job.kind === PICK_KIND) {
    // The class's own brief; this tab's remembered form only when the class has none.
    const context = await classContext(job.classId)
    const kept = recallPick(job.id)
    return { pick: { ...shared, brief: followUpBrief(context.brief ?? kept?.brief ?? null, list.targetSec, '') } }
  }
  // ADR 0008 section 6: the class's current draft is the base; nothing to change is sent.
  const found = await getClass(job.classId)
  if (found.currentRevisionId === null) throw new ApiError(409, 'stale_base', null, undefined)
  return { change: { ...shared, base_revision_id: found.currentRevisionId } }
}

/**
 * "Create the playlist again" (ADR 0008 section 6): a resume job for a list the user already
 * approved. The approval is the receipt, so nothing is approved again.
 */
export function useResume(job: Job) {
  const t = useT()
  const { navigate } = useRouter()
  const action = useStart()
  const create = () => {
    const revisionId = job.approvalRevisionId
    if (revisionId === null) return
    void action.start({
      scope: `resume.${job.id}`,
      button: t('songs.ended.createAgain'),
      prepare: () => resumeInput(job, revisionId),
      task: async (key, listener, input) => {
        const created = await ('pick' in input
          ? createPickJob(input.pick, key, listener)
          : createReviseSongsJob(input.change, key, listener))
        return { input, created }
      },
      done: ({ input, created }) => {
        if ('pick' in input) rememberPick(created.id, input.pick)
        forgetInput(job.id)
        navigate(`/jobs/${created.id}`)
      },
      describe,
    })
  }
  return { create, action }
}

export function usePickAgain(job: Job) {
  const t = useT()
  const { navigate } = useRouter()
  const action = useStart()
  const kept = recallPick(job.id)
  const again = () => {
    if (kept === null) {
      navigate(startAgainPath(job.classId))
      return
    }
    void action.start({
      scope: `again.${job.id}`,
      button: t('songs.ended.pickAgain'),
      prepare: async (): Promise<PickInput> => {
        const ids = await currentConnectionIds()
        return {
          class_id: job.classId,
          brief: kept.brief,
          mode: 'pick',
          // A list made from the user's own playlist (Amendment 26) is made from it again, not picked.
          ...(kept.source === undefined ? {} : { source: kept.source }),
          mowl_connection_id: ids.mowl,
          spotify_connection_id: ids.spotify,
        }
      },
      task: async (key, listener, input) => ({ input, created: await createPickJob(input, key, listener) }),
      done: ({ input, created }) => {
        rememberPick(created.id, input)
        forgetInput(job.id)
        navigate(`/jobs/${created.id}`)
      },
      describe,
    })
  }
  return { again, action, remembered: kept !== null }
}
