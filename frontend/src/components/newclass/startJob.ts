import { ApiError } from '../../api/client'
import type { Listener } from '../../api/deadline'
import { createDesignJob, type DesignInput } from '../../api/jobs'
import { createPickJob } from '../../api/songs'
import { rememberInput, rememberPick } from '../../lib/submittedInput'
import type { JobPlan } from './jobPlan'

/**
 * The scope of the key that starts a new class (`hooks/useStart.ts`). The composer, the start screen and the
 * advanced form share it: whichever is used after a lost answer, it finds the class that did start.
 */
export const NEW_CLASS = 'new-class'

/**
 * Starts the job `planJob` chose and returns its id. A `source` job the server refuses with
 * `song_picking_off` (the kill switch of classbeat's Spotify writes, which writes nothing) becomes
 * the write-free `design_draft` on the same playlist; `onDraft` is called before that request so
 * the caller words its errors as a design's. Every other refusal is answered as it is.
 *
 * Both use the same key, so only one of them can ever start. When the answer to the draft was lost, a repeat
 * finds the key taken by a job of another kind (`idempotency_mismatch`): it asks for the draft again, and
 * gets either that draft or, when something else was started with the key, the same refusal.
 */
export async function startPlanned(
  plan: JobPlan,
  key: string,
  listener: Listener,
  /** Throws when a newer press took over: then the draft is not asked for. */
  turn: () => void,
  onDraft: () => void,
): Promise<string> {
  if (plan.kind === 'draft') return draft(plan.draft, key, listener)
  try {
    const job = await createPickJob(plan.pick, key, listener)
    rememberPick(job.id, plan.pick)
    return job.id
  } catch (error) {
    const asDraft = error instanceof ApiError && (error.reason === 'song_picking_off' || error.reason === 'idempotency_mismatch')
    if (plan.kind !== 'source' || !asDraft) throw error
    turn()
    onDraft()
    return draft(plan.fallback, key, listener)
  }
}

async function draft(input: DesignInput, key: string, listener: Listener): Promise<string> {
  const job = await createDesignJob(input, key, listener)
  rememberInput(job.id, input)
  return job.id
}
