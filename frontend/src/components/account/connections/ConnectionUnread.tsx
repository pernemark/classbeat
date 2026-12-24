import type { ReadFailure } from '../../../lib/readState'
import { ReadFailed } from '../../ReadFailed'

/** A connection whose status could not be read: its place in the list, by name, with the retry. */
export function ConnectionUnread({
  name,
  failure,
  reading,
  onRetry,
}: {
  name: string
  failure: ReadFailure
  reading: boolean
  onRetry: () => void
}) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line p-4" data-testid="connection-unread">
      <h3 className="m-0 text-base font-semibold">{name}</h3>
      <ReadFailed failure={failure} reading={reading} onRetry={onRetry} />
    </li>
  )
}
