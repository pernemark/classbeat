import { adminError } from '../../api/admin'
import { Loading } from '../../components/Loading'
import { ReadFailed } from '../../components/ReadFailed'
import type { AdminRead } from './useAdminRead'

export type Shown = Pick<AdminRead<unknown>, 'data' | 'failure' | 'error' | 'reading' | 'other' | 'retry'>

/**
 * What an admin page says about its read: "Loading", or why it brought nothing and "Try again". The text
 * never claims that a change went through: a read after a refused or lost write fails the same way.
 */
export function ReadState({ read }: { read: Shown }) {
  if (read.failure !== null) {
    return (
      <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} message={adminError(read.error)} />
    )
  }
  return read.data === undefined || read.other ? <Loading /> : null
}
