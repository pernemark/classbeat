import type { Listener } from './deadline'
import { object, optionalText, text } from './decode'
import { isTerminal } from './jobs'
import { EndedStartError, keyedStart } from './keyedStart'

/**
 * "Create the playlist again" (ADR 0038 section 7, #1189): `POST /api/classes/{id}/resume-songs`
 * with an `Idempotency-Key` and no body. The server builds the resume from the approval receipt
 * (the approved list, its hash, its sketch and `save`) and takes no credit; it is NOT
 * `POST /api/jobs` mode `resume`, which is `receipt_invalid` for a composer list. One job per key
 * (`hooks/useStart.ts` keeps it); the answer names the job and its state.
 */
export function resumePlaylist(classId: string, key: string, listener: Listener): Promise<string> {
  return keyedStart(
    `/api/classes/${encodeURIComponent(classId)}/resume-songs`,
    { body: {}, key },
    listener,
    (raw) => {
      const answer = object(raw, 'resume job')
      return { jobId: text(answer, 'job_id'), state: optionalText(answer, 'state') }
    },
    ({ state }) => {
      if (state !== null && isTerminal(state)) throw new EndedStartError(classId, state === 'completed')
    },
  ).then(({ jobId }) => jobId)
}
