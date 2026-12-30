import { useState } from 'react'
import { ApiError } from '../../api/client'
import { getConnections } from '../../api/connections'
import type { Job } from '../../api/jobs'
import { createApplyJob, createReplanJob, type MixChoicesBody } from '../../api/studioMix'
import { studioError } from '../../api/studioSongs'
import type { Timeline } from '../../api/studioOutputs'
import { useT } from '../../i18n/I18n'
import { useRouter } from '../../router/Router'
import { useStart } from '../../hooks/useStart'

/**
 * The two jobs the mix screen can start, each only from the user's click: **Apply these choices**
 * (`apply_mix_choices`: a new draft, no model) and **Re-plan the other songs** (a `studio_revise`
 * with the choices: a new proposal). Both go to the job's page. `refused` is the reason a job was
 * refused when it was created (for example `plan_class_too_long`, which only the job's gates know),
 * for the choices it was refused on, so the screen can offer the re-plan or Change songs for it.
 */
export function useMixActions(classId: string, timeline: Timeline, choices: MixChoicesBody) {
  const t = useT()
  const { navigate } = useRouter()
  const start = useStart()
  const key = JSON.stringify([timeline.revisionId, timeline.contentHash, choices])
  const [refusal, setRefusal] = useState<{ key: string; reason: string } | null>(null)
  const base = { classId, revisionId: timeline.revisionId, contentHash: timeline.contentHash, choices }
  const shared = {
    // One of the two at a time: with one key, the server never starts the other after a lost answer.
    scope: `studio-mix.${timeline.revisionId}`,
    done: (job: Job) => {
      navigate(`/jobs/${job.id}`)
    },
    describe: (error: unknown): string => {
      if (error instanceof ApiError && error.reason !== null) setRefusal({ key, reason: error.reason })
      return studioError(error)
    },
  }

  const apply = () => {
    void start.start({
      ...shared,
      button: t('studio.mix.apply'),
      task: (idempotencyKey, listener) => createApplyJob(base, idempotencyKey, listener),
    })
  }

  const replan = () => {
    void start.start({
      ...shared,
      button: t('studio.mix.replan'),
      about: key,
      prepare: connectedSwedebeat,
      task: (idempotencyKey, listener, connectionId: string) =>
        createReplanJob({ ...base, connectionId, request: t('studio.mix.replanRequest') }, idempotencyKey, listener),
    })
  }

  return { start, busy: start.busy, refused: refusal?.key === key ? refusal.reason : null, apply, replan }
}

async function connectedSwedebeat(): Promise<string> {
  const connection = (await getConnections()).find((c) => c.provider === 'swedebeat')
  if (connection === undefined || connection.status !== 'connected') throw new ApiError(409, 'not_connected', null, undefined)
  return connection.id
}
