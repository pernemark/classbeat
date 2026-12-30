import { ApiError, listening, postListening } from './client'
import { decodeDeleted, getClass, type Deleted } from './classes'
import { readAnswer, type Listener } from './deadline'

// What the class page changes at once, without a job (backend `classes/routes.py`, `classes/edit_routes.py`).
// Every call says when its answer is late (`deadline.ts`).

const base = (classId: string) => `/api/classes/${encodeURIComponent(classId)}`

/**
 * Makes `revisionId` the current revision. `contentHash` is the hash of the content shown, `expected` the
 * version that was current at the press: a pick that arrives after a newer one is refused (`stale_revision`).
 */
export async function pickCurrent(classId: string, revisionId: string, contentHash: string, expected: string | null, listener: Listener): Promise<void> {
  const body = { revision_id: revisionId, content_hash: contentHash, ...(expected !== null ? { expected_current_id: expected } : {}) }
  await postListening(`${base(classId)}/current`, body, listener)
}

export async function deleteClass(classId: string, confirmUncertain: boolean, listener: Listener): Promise<Deleted> {
  const query = confirmUncertain ? '?confirm_uncertain=true' : ''
  return readAnswer(await listening('DELETE', `${base(classId)}${query}`, listener), decodeDeleted)
}

/** Whether the class is still there. */
export async function classIsThere(classId: string): Promise<boolean> {
  try {
    await getClass(classId)
    return true
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return false
    throw error
  }
}

/** Dismisses a pattern note for this class, or shows it again (ADR 0017 section 4); both idempotent. */
export async function setRuleDismissed(classId: string, ruleId: string, dismissed: boolean, listener: Listener): Promise<void> {
  await listening(dismissed ? 'PUT' : 'DELETE', `${base(classId)}/dismissed-rules/${encodeURIComponent(ruleId)}`, listener)
}
