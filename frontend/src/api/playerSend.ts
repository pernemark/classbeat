import type { Listener } from './deadline'
import { startJob, type Job } from './jobs'

// Send to player (ADR 0034 section 5). The press is the approval of one revision: the browser
// sends ids and the revision's content hash, never a document or a publication number.

export interface SendToPlayerInput {
  class_id: string
  revision_id: string
  /** Lower-case hex SHA-256 of the revision's canonical content, as the page shows it. */
  content_hash: string
}

export const PLAYER_SEND_KIND = 'send_to_player'
/** The external-operation kinds of the player (backend `operations/kinds.py`). */
export const PLAYER_SEND_OPERATION = 'player_send'
export const PLAYER_REMOVE_OPERATION = 'player_remove'

export function createSendToPlayerJob(input: SendToPlayerInput, idempotencyKey: string, listener: Listener): Promise<Job> {
  return startJob(PLAYER_SEND_KIND, input, idempotencyKey, listener)
}
