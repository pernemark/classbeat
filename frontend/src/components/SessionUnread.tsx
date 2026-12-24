import { useState } from 'react'
import { useSession } from '../auth/SessionContext'
import { ReadFailed } from './ReadFailed'

/**
 * The session could not be read: it is not known whether anyone is signed in. Shown by the page
 * frame on every page, with the retry.
 */
export function SessionUnread() {
  const { failure, refresh } = useSession()
  const [reading, setReading] = useState(false)
  const retry = () => {
    setReading(true)
    void refresh().finally(() => {
      setReading(false)
    })
  }
  return (
    <div className="mb-4">
      <ReadFailed failure={failure ?? 'failed'} reading={reading} onRetry={retry} />
    </div>
  )
}
