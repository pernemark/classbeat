import type { ReadFailure } from '../../../lib/readState'
import { ReadFailed } from '../../ReadFailed'

/**
 * A connection whose status could not be read: its place in the list, with the retry. It is named only
 * for a user known to be offered it; otherwise nothing says which product they might not have.
 */
export function ConnectionUnread({
  name,
  failure,
  reading,
  onRetry,
}: {
  name: string | null
  failure: ReadFailure
  reading: boolean
  onRetry: () => void
}) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line p-4" data-testid="connection-unread">
      {name !== null ? <h3 className="m-0 text-base font-semibold">{name}</h3> : null}
      <ReadFailed failure={failure} reading={reading} onRetry={onRetry} />
    </li>
  )
}
