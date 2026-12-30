import { ApiError } from '../../api/client'
import type { Listener } from '../../api/deadline'
import {
  checkAgain,
  confirmMix,
  createAnotherAnyway,
  getOutputs,
  type OutputAction,
  type OutputStatus,
} from '../../api/studioOutputStates'
import { studioError } from '../../api/studioSongs'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { newIdempotencyKey } from '../../lib/submittedInput'

type Pressed = Exclude<OutputAction, 'retry'>

const SENT: Record<Pressed, (classId: string, status: OutputStatus, listener: Listener) => Promise<OutputStatus>> = {
  confirm: (classId, s, listener) => confirmMix(classId, s.revisionId, newIdempotencyKey(), listener),
  check_again: (classId, s, listener) => checkAgain(classId, s.revisionId, s.output, newIdempotencyKey(), listener),
  create_another: (classId, s, listener) => createAnotherAnyway(classId, s.revisionId, s.output, newIdempotencyKey(), listener),
}

/** Whether the output, read again, shows that the action went through. A check may also have found nothing new. */
const WENT: Record<Pressed, (was: OutputStatus, now: OutputStatus) => boolean> = {
  confirm: (_, now) => now.state === 'done',
  check_again: (was, now) => now.state !== was.state || now.checkReason !== was.checkReason || now.candidate?.name !== was.candidate?.name,
  create_another: (was, now) => now.superseded || now.attempt > was.attempt,
}

/** The output is in another state than the page shows. */
const isStale = (error: unknown) =>
  error instanceof ApiError && (error.reason === 'nothing_to_confirm' || error.reason === 'not_in_doubt')

/**
 * The actions on one output in doubt. The routes act on the output as it is when they are called and make
 * nothing of the key (`studio_output_actions.py`), so a late or lost one is never sent again before the
 * outputs were read: a second "Create another anyway" could mean a newer attempt. That one is not sent any more
 * either once its row is gone from the page; the question is still there for who comes back.
 */
export function useOutputAction(
  classId: string,
  status: OutputStatus,
  onChange: (next: OutputStatus) => void,
  /** Read the outputs again. */
  onStale: () => void,
) {
  const write = useCheckedWrite<OutputStatus>({
    read: async () => {
      const view = await getOutputs(classId)
      const own = view?.outputs.find((o) => o.revisionId === status.revisionId && o.output === status.output)
      if (own === undefined) throw new Error('output not found')
      return own
    },
    show: onChange,
    sure: true,
  })
  const press = (action: Pressed, onDone: () => void) => {
    void write.send((listener) => SENT[action](classId, status, listener), {
      about: action,
      whileShown: action === 'create_another',
      went: (now) => WENT[action](status, now),
      // After a lost answer the refusal may be the first one's doing: what the output is now says it.
      already: (error, doubt) => doubt && isStale(error),
      done: (answer, seen) => {
        onDone()
        if (answer !== null) onChange(answer)
        else if (seen === null) onStale()
      },
      describe: (error) => {
        if (isStale(error)) onStale()
        return studioError(error)
      },
    })
  }
  return { write, press }
}
