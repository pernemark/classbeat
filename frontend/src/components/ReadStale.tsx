import type { Read } from '../hooks/useRead'
import { ReadFailed } from './ReadFailed'

/** Over content that is shown: the read after a change brought nothing, so what is shown is old. */
export function ReadStale<T>({ read }: { read: Pick<Read<T>, 'data' | 'failure' | 'reading' | 'retry'> }) {
  if (read.data === undefined || read.failure === null) return null
  return <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} stale />
}
