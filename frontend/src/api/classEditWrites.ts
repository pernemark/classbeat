import type { EditOp, EditStep } from './classEdits'
import { postListening } from './client'
import type { Listener } from './deadline'

// The editor's writes, told when their answer is late or lost. Both name the draft they were made on, and
// the server refuses them when it is not the current one any more (`classes/user_edit.py`,
// `classes/service.py`: `stale_revision`), so of two sends made on one draft the later one is refused once the
// other was made. Only if that one has been undone by then does the draft count as current again.

const base = (classId: string) => `/api/classes/${encodeURIComponent(classId)}`

export async function sendEdit(classId: string, baseRevisionId: string, edit: EditOp, listener: Listener): Promise<void> {
  await postListening(`${base(classId)}/edits`, { base_revision_id: baseRevisionId, edit }, listener)
}

/** An undo or redo: the pick of `step`, valid only while `expectedCurrentId` is still the current version. */
export async function sendStep(classId: string, step: EditStep, expectedCurrentId: string, listener: Listener): Promise<void> {
  const body = { revision_id: step.revisionId, content_hash: step.contentHash, expected_current_id: expectedCurrentId }
  await postListening(`${base(classId)}/current`, body, listener)
}
