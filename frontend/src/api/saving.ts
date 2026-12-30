import { post } from './client'
import type { Listener } from './deadline'
import { decodeJob, startJob, type Job } from './jobs'

// Save and Update (ADR 0007 sections 5 to 7). The approval is the click on one revision: the
// browser names rows by id and hash, never a workout body, a program id or a playlist id.

export interface SaveInput {
  class_id: string
  revision_id: string
  /** Lower-case hex SHA-256 of the revision's canonical content, as the page shows it. */
  content_hash: string
  mowl_connection_id: string
  /** Set only by the composer page's save of `save_pending` (ADR 0038 section 7): the phase-2 job. */
  save_pending_job_id?: string
}

export interface UpdateInput extends SaveInput {
  /** The user's own saved row of this class: the only program an Update may write. */
  saved_workout_id: string
  /** Set only by the page's "Update anyway" confirmation (section 7). */
  overwrite: boolean
}

export async function createSaveJob(input: SaveInput, idempotencyKey: string): Promise<Job> {
  const body = { kind: 'save_workout', input }
  return decodeJob(await post('/api/jobs', body, { 'Idempotency-Key': idempotencyKey }))
}

export const SAVE_KIND = 'save_workout'
export const UPDATE_KIND = 'update_workout'

/** The same for a page that says so when no answer comes (`createSaveJob` is what #1652 has still to replace). */
export function startSave(input: SaveInput, idempotencyKey: string, listener: Listener): Promise<Job> {
  return startJob(SAVE_KIND, input, idempotencyKey, listener)
}

export function startUpdate(input: UpdateInput, idempotencyKey: string, listener: Listener): Promise<Job> {
  return startJob(UPDATE_KIND, input, idempotencyKey, listener)
}

export const SAVE_OPERATION = 'mowl_save_workout'
export const UPDATE_OPERATION = 'mowl_update_workout'
