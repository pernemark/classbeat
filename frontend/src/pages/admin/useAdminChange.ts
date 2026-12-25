import { adminError } from '../../api/admin'
import type { Listener } from '../../api/deadline'
import { useCheckedWrite, type CheckedOptions, type CheckedSend } from '../../hooks/useCheckedWrite'
import { useAdminWrite } from './StepUp'

/**
 * `useCheckedWrite` for an admin write (#1650): behind the step-up, with the admin area's texts for a
 * refusal. With no answer the state is read again; the card says what was seen with `WriteUnknown`.
 */
export function useAdminChange<S>(options: CheckedOptions<S>) {
  const stepUp = useAdminWrite()
  const write = useCheckedWrite(options)
  const send = <T,>(task: (listener: Listener) => Promise<T>, sent: CheckedSend<T, S>) =>
    write.send((listener) => stepUp(() => task(listener)), { describe: adminError, ...sent })
  return { ...write, send }
}
