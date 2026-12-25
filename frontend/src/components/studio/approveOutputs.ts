import type { Listener } from '../../api/deadline'
import type { Job } from '../../api/jobs'
import { EndedStartError } from '../../api/keyedStart'
import { chooseOutputs, type Output } from '../../api/studioOutputs'
import { getOutputs, type OutputStatus } from '../../api/studioOutputStates'
import type { Turn } from '../../hooks/useWrite'
import { actionKey, dropActionKey } from '../../lib/submittedInput'

export interface Approval {
  classId: string
  /** The scope of the key (`hooks/useStart.ts`). */
  scope: string
  input: { revisionId: string; contentHash: string; outputs: readonly Output[] }
  /** The outputs as the page showed them when Approve was pressed. */
  shown: readonly OutputStatus[]
}

const of = (revisionId: string, outputs: readonly OutputStatus[]) => outputs.filter((o) => o.revisionId === revisionId)
/** The page says that approving again tries it once more. */
const mayRetry = (status: OutputStatus) => status.superseded || status.actions.includes('retry')

/**
 * Approves the outputs. The answer can be a job that ended long ago: the start of an earlier press whose own
 * answer was lost. When the page already showed how that one ended, and that approving tries again, this press
 * is that new try and gets a key of its own; else the user is told (`useStart`). What an output has
 * finished is not made again by a new job (`swedebeat_studio/outputs_attempt.py`).
 */
export async function approveOutputs({ classId, scope, input, shown }: Approval, key: string, listener: Listener, turn: Turn): Promise<Job> {
  try {
    return await chooseOutputs(classId, input, key, listener)
  } catch (error) {
    const before = of(input.revisionId, shown)
    if (!(error instanceof EndedStartError) || !before.some(mayRetry)) throw error
    const now = await getOutputs(classId).catch(() => null)
    turn()
    if (now === null || JSON.stringify(of(input.revisionId, now.outputs)) !== JSON.stringify(before)) throw error
    dropActionKey(scope)
    return chooseOutputs(classId, input, actionKey(scope), listener)
  }
}
